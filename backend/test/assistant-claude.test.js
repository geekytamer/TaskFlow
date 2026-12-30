const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const request = require('supertest');

const { claudeChat, claudeConfigFromEnv, costNano, spendMonth, withFallback, CLAUDE_MODEL } = require('../dist/assistant/claude');
const { staticPrompt } = require('../dist/assistant/agent');
const { ModelUnavailableError } = require('../dist/assistant/model');
const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { makeTmpDir } = require('./helpers/tmp');

const USAGE = { input_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 3000, output_tokens: 1 };

/** A local stand-in for the Messages API; `reply` says what each call gets. */
async function fakeClaude(t, reply = {}) {
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      asked.push({ url: req.url, key: req.headers.authorization, body: JSON.parse(body) });
      if (reply.status) { res.writeHead(reply.status, { 'content-type': 'application/json', 'x-should-retry': 'false' }); res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'no' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: CLAUDE_MODEL, content: [], stop_reason: null, stop_sequence: null, usage: USAGE } });
      send('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } });
      send('content_block_stop', { index: 0 });
      send('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
      for (const piece of reply.pieces ?? ['مر', 'حبا']) send('content_block_delta', { index: 1, delta: { type: 'text_delta', text: piece } });
      if (reply.cut) { setTimeout(() => res.destroy(), 30); return; }
      send('content_block_stop', { index: 1 });
      send('message_delta', { delta: { stop_reason: reply.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } });
      send('message_stop', {});
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { asked, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

const ledgerOf = (start = 0) => {
  const l = { nano: start, calls: [], assistantSpendNano: () => l.nano, addAssistantSpend: (_m, u, n) => { l.nano += n; l.calls.push(u); } };
  return l;
};
const config = (baseUrl, more = {}) => ({ apiKey: 'test-key', limitUsd: 20, effort: 'medium', timeoutMs: 5000, baseUrl, ...more });
const ask = [{ role: 'system', content: `${staticPrompt('text')}\n\nYou act for Sara.` }, { role: 'user', content: 'كم مهمة؟' }];

test('claude config: off without its own key, $20 unless a sound limit is given, 0 turns it off', () => {
  assert.equal(claudeConfigFromEnv({ ANTHROPIC_API_KEY: 'x' }), null);
  assert.equal(claudeConfigFromEnv({ AI_CLAUDE_API_KEY: ' ' }), null);
  assert.equal(claudeConfigFromEnv({ AI_CLAUDE_API_KEY: 'k' }).limitUsd, 20);
  for (const bad of ['', '20$', '-5', 'Infinity']) assert.equal(claudeConfigFromEnv({ AI_CLAUDE_API_KEY: 'k', AI_MONTHLY_LIMIT_USD: bad }).limitUsd, 20, bad);
  assert.equal(claudeConfigFromEnv({ AI_CLAUDE_API_KEY: 'k', AI_MONTHLY_LIMIT_USD: '7.5' }).limitUsd, 7.5);
  assert.equal(claudeConfigFromEnv({ AI_CLAUDE_API_KEY: 'k', AI_MONTHLY_LIMIT_USD: '0' }), null);
});

test('claude cost: the published prices, and five times past 100K tokens of prompt', () => {
  const M = 1e6;
  assert.equal(costNano({ input: 10_000, cacheWrite: 0, cacheRead: 0, output: M }) / 1e9, 0.501);
  assert.equal(costNano({ input: 0, cacheWrite: 50_000, cacheRead: 50_000, output: 0 }), 50_000 * 125 + 50_000 * 10);
  assert.equal(costNano({ input: M, cacheWrite: 0, cacheRead: 0, output: M }) / 1e9, 0.5 + 2.5);
});

test('claude: what is sent, the streamed answer without its thinking, and the cost counted', async (t) => {
  const { asked, baseUrl } = await fakeClaude(t);
  const ledger = ledgerOf();
  const pieces = [];
  const answer = await claudeChat(config(baseUrl), ledger)([...ask, { role: 'assistant', content: '' }, { role: 'user', content: 'Continue' }], [], (p) => pieces.push(p));
  assert.equal(answer.content, 'مرحبا');
  assert.deepEqual(pieces, ['مر', 'حبا']);
  const { body, key, url } = asked[0];
  assert.equal(url, '/v1/messages');
  assert.equal(key, 'Bearer test-key');
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.equal(body.temperature, undefined);
  assert.deepEqual(body.output_config, { effort: 'medium' });
  assert.equal(body.system[0].text, staticPrompt('text'));
  assert.ok(body.system[0].cache_control);
  assert.equal(body.system[1].text, 'You act for Sara.');
  assert.deepEqual(body.messages.map((m) => m.role), ['user', 'user'], 'an empty turn is not sent');
  assert.deepEqual(ledger.calls, [{ input: 100, cacheWrite: 2000, cacheRead: 3000, output: 40 }]);
  assert.equal(ledger.nano, 100 * 100 + 2000 * 125 + 3000 * 10 + 40 * 500);
});

test('claude: at the monthly limit nothing is sent and the local model answers', async (t) => {
  const { asked, baseUrl } = await fakeClaude(t);
  const logs = [];
  const paid = claudeChat(config(baseUrl), ledgerOf(19.999e9), (m) => logs.push(m));
  const chat = withFallback(paid, async () => ({ content: 'local' }));
  assert.equal((await chat(ask, [])).content, 'local');
  assert.equal((await chat(ask, [])).content, 'local');
  assert.equal(asked.length, 0);
  assert.equal(logs.length, 1, 'said once a month, not on every question');
  await assert.rejects(withFallback(paid, null)(ask, []), /spending limit/);
  await assert.rejects(withFallback(paid, async () => { throw new ModelUnavailableError('mac asleep'); })(ask, []), /spending limit/);
});

test('claude: many questions at once cannot pass the limit together', async (t) => {
  const { asked, baseUrl } = await fakeClaude(t);
  // Room for one worst case (about a cent), not two.
  const chat = withFallback(claudeChat(config(baseUrl, { limitUsd: 0.012 }), ledgerOf()), async () => ({ content: 'local' }));
  const answers = await Promise.all([1, 2, 3, 4].map(() => chat(ask, [])));
  assert.equal(asked.length, 1);
  assert.equal(answers.filter((a) => a.content === 'local').length, 3);
});

test('claude: an error, a refusal or a cut-off answer falls back; a cut one is still counted', async (t) => {
  const local = [];
  const second = async (_m, _t, onDelta) => { local.push(Boolean(onDelta)); return { content: 'local' }; };
  for (const [reply, counted, streams] of [[{ status: 401 }, 0, true], [{ status: 529 }, 0, true], [{ stop: 'refusal' }, 1, false], [{ stop: 'max_tokens' }, 1, false], [{ cut: true }, 1, false]]) {
    const { baseUrl } = await fakeClaude(t, reply);
    const ledger = ledgerOf();
    const answer = await withFallback(claudeChat(config(baseUrl), ledger), second)(ask, [], () => {});
    assert.equal(answer.content, 'local', JSON.stringify(reply));
    assert.equal(ledger.calls.length, counted, JSON.stringify(reply));
    if (counted) assert.ok(ledger.nano > 0);
    assert.equal(local.pop(), streams, 'a second answer is never appended to half of the first on screen');
  }
});

test('claude: the key is never in a log or an error', async (t) => {
  const { baseUrl } = await fakeClaude(t, { status: 401 });
  const logs = [];
  await assert.rejects(claudeChat(config(baseUrl, { apiKey: 'sk-secret' }), ledgerOf(), (m) => logs.push(m))(ask, []), (e) => e instanceof ModelUnavailableError && !e.message.includes('sk-secret'));
  assert.match(logs[0], /401/);
  assert.ok(!logs.join().includes('sk-secret'));
});

test('spend is kept in the database and shown to a super admin only', async (t) => {
  process.env.AI_CLAUDE_API_KEY = 'test-key';
  t.after(() => { delete process.env.AI_CLAUDE_API_KEY; });
  const dbPath = path.join(makeTmpDir('taskflow-claude-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: true });
  const month = spendMonth();
  store.addAssistantSpend(month, { input: 1, cacheWrite: 2, cacheRead: 3, output: 4 }, 1_000_000_000);
  store.addAssistantSpend(month, { input: 1, cacheWrite: 2, cacheRead: 3, output: 4 }, 500_000_000);
  store.addAssistantSpend('2020-01', { input: 1, cacheWrite: 0, cacheRead: 0, output: 0 }, 9);
  assert.equal(store.assistantSpendNano(month), 1_500_000_000);
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: { info() {}, warn() {}, error() {} } });
  const admin = store.listUsers().find((u) => u.email === 'admin@taskflow.com');
  const companyId = store.listCompanies()[0].id;
  const read = async (user) => (await request(app).get(`/companies/${companyId}/assistant/settings`).set('authorization', `Bearer ${store.issueToken(user.id)}`)).body;
  const status = (await request(app).get('/assistant/status').set('authorization', `Bearer ${store.issueToken(admin.id)}`)).body;
  assert.deepEqual(status, { enabled: true, model: 'claude-haiku-5-5', readsPapers: true });
  assert.equal((await read(admin)).spend, undefined, 'a company admin does not see the server\'s bill');
  store.db.prepare('UPDATE users SET isSuperAdmin = 1 WHERE id = ?').run(admin.id);
  assert.deepEqual((await read(admin)).spend, { usedUsd: 1.5, limitUsd: 20 });
});

test('a script without its opening fence runs; a sentence that starts like one is an answer', async () => {
  const { codeBlockOf, runAgent } = require('../dist/assistant/agent');
  assert.equal(codeBlockOf("return await tf.createTasks([{ title: 'A' }]);\n```"), "return await tf.createTasks([{ title: 'A' }]);");
  assert.equal(codeBlockOf('const res = await tf.createTasks([]);\nreturn res;'), 'const res = await tf.createTasks([]);\nreturn res;');
  for (const answer of ['Return the goods to the supplier (then await tf.x).', 'Let me know if you await api.get(1);', 'return the item', 'const is a keyword.', 'You have 3 tasks.']) assert.equal(codeBlockOf(answer), undefined, answer);

  const answers = ["const res = await tf.createTasks([{ title: 'Visited the bank', status: 'Done' }]);\nreturn res;", 'Let me know when the bank replies.'];
  const ran = [];
  const shown = [];
  const chat = async (_m, _t, onDelta) => { const text = answers.shift(); for (const c of text) onDelta(c); return { content: text }; };
  const out = await runAgent(chat, 'sys', [{ role: 'user', content: 'hi' }], { search: () => '', run: async (code) => { ran.push(code); return { ok: true, value: 1, logs: [] }; } }, 4, 'text', { onReply: (x) => shown.push(x) });
  assert.equal(ran.length, 1);
  assert.equal(out.reply, 'Let me know when the bank replies.');
  assert.ok(!shown.some((x) => /const|await/.test(x)), JSON.stringify(shown.slice(0, 5)));
});
