const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const request = require('supertest');

const { createServer } = require('../dist/server');
const { DataStore } = require('../dist/data/store');
const { setGreenFetch } = require('../dist/services/greenApi');
const { setDocumentPdfRenderer } = require('../dist/pdf/document-pdf');
const { DEFAULT_AGREEMENT_TERMS, DEFAULT_AGREEMENT_TERMS_EN } = require('../dist/crm/agreements');
const { makeTmpDir } = require('./helpers/tmp');

/**
 * Influencer agreements: one per person on a campaign, ready to send. A draft
 * follows the campaign; a sent agreement is frozen and the influencer accepts
 * it from the share link. Browser and WhatsApp are faked.
 */

const quiet = { info() {}, warn() {}, error() {} };
const FAKE_PDF = Buffer.from('%PDF-1.4 fake');
const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const build = () => {
  const dbPath = path.join(makeTmpDir('taskflow-agreements-'), 'taskflow.db');
  const store = new DataStore({ dbPath, seedOnEmpty: false });
  const company = store.createCompany({ name: 'Peak Media', website: '', address: '' });
  const member = (name, role) => store.createUser({ name, email: `${name.toLowerCase()}@peak.test`, password: 'x', role, companyIds: [company.id], companyRoles: [{ companyId: company.id, role }] });
  const ada = member('Ada', 'Admin');
  const app = createServer({ store, dbPath, seedOnEmpty: false, allowSeedReset: false, logger: quiet }).listen(0);
  app.unref();
  const auth = { Authorization: `Bearer ${store.issueToken(ada.id)}` };
  const client = store.createContact({ companyId: company.id, kind: 'Organization', name: 'FORD', roles: ['Client'] });
  const khalifa = store.createContact({ companyId: company.id, name: 'Khalifa Al Balushi', phone: '+968 9111 1111', influencerHandle: 'https://instagram.com/k5_iii/' });
  const sara = store.createContact({ companyId: company.id, name: 'Sara', phone: '+968 9222 2222' });
  const campaign = store.createCrmCampaign({ companyId: company.id, name: 'Nizwa opening', contactId: client.id, status: 'Proposal' });
  const add = (who, title, cost, extra = {}) => store.createCampaignDeliverable({
    companyId: company.id, campaignId: campaign.id, title, platform: 'Instagram', price: cost * 2, cost,
    fulfillment: 'External', vendorContactId: who.id, ...extra,
  });
  const reel = add(khalifa, 'Reel', 300, { dueDate: new Date('2026-12-20T00:00:00Z') });
  const story = add(khalifa, 'Story', 100);
  const saraReel = add(sara, 'Reel', 250);
  return { app, store, company, ada, auth, client, khalifa, sara, campaign, reel, story, saraReel };
};
test.afterEach(() => { setGreenFetch(null); setDocumentPdfRenderer(null); });

const list = async (ctx) => {
  const res = await request(ctx.app).get(`/campaigns/${ctx.campaign.id}/agreements`).set(ctx.auth);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};
const of = (rows, who) => rows.find((a) => a.contactId === who.id);

test('each influencer on a campaign has a ready agreement: their work, their fee, the terms', async () => {
  const ctx = build();
  const rows = await list(ctx);
  assert.equal(rows.length, 2);
  const k = of(rows, ctx.khalifa);
  assert.equal(k.status, 'draft');
  assert.equal(k.influencerName, 'Khalifa Al Balushi');
  assert.deepEqual(k.handles, ['@k5_iii']);
  assert.equal(k.campaignName, 'Nizwa opening');
  assert.equal(k.clientName, 'FORD');
  assert.deepEqual(k.items.map((i) => i.title).sort(), ['Reel', 'Story']);
  assert.equal(k.fee, 400, 'the fee is what the influencer is paid (cost), not the client price');
  assert.equal(k.terms, DEFAULT_AGREEMENT_TERMS);
  assert.equal(k.termsEn, DEFAULT_AGREEMENT_TERMS_EN);
  assert.equal(of(rows, ctx.sara).fee, 250);
  // Calling again never duplicates.
  assert.equal((await list(ctx)).length, 2);
});

test('a draft follows the campaign; a cancelled or removed person loses only a draft', async () => {
  const ctx = build();
  await list(ctx);
  ctx.store.updateCampaignDeliverable(ctx.story.id, { cost: 150 });
  assert.equal(of(await list(ctx), ctx.khalifa).fee, 450);
  ctx.store.updateCampaignDeliverable(ctx.saraReel.id, { status: 'Cancelled' });
  assert.equal(of(await list(ctx), ctx.sara), undefined);
});

test('company terms and per-agreement terms; empty text goes back to the default', async () => {
  const ctx = build();
  const set = await request(ctx.app).put(`/companies/${ctx.company.id}/agreement-terms`).set(ctx.auth).send({ terms: 'Peak terms' });
  assert.equal(set.body.terms, 'Peak terms');
  const k = of(await list(ctx), ctx.khalifa);
  assert.equal(k.terms, 'Peak terms');
  const own = await request(ctx.app).put(`/campaign-agreements/${k.id}`).set(ctx.auth).send({ terms: 'Only for Khalifa' });
  assert.deepEqual([own.body.terms, own.body.ownTerms], ['Only for Khalifa', true]);
  const back = await request(ctx.app).put(`/campaign-agreements/${k.id}`).set(ctx.auth).send({ terms: '' });
  assert.deepEqual([back.body.terms, back.body.ownTerms], ['Peak terms', false]);
  // English is set and falls back on its own; per-agreement English alone keeps the company's Arabic.
  const en = await request(ctx.app).put(`/companies/${ctx.company.id}/agreement-terms`).set(ctx.auth).send({ terms: 'Peak terms', termsEn: 'Peak English' });
  assert.deepEqual([en.body.terms, en.body.termsEn], ['Peak terms', 'Peak English']);
  const ownEn = await request(ctx.app).put(`/campaign-agreements/${k.id}`).set(ctx.auth).send({ termsEn: 'Khalifa English' });
  assert.deepEqual([ownEn.body.terms, ownEn.body.termsEn, ownEn.body.ownTerms], ['Peak terms', 'Khalifa English', true]);
  const pub = await request(ctx.app).get(`/public/agreements/${k.id}`);
  assert.equal(pub.body.termsEn, 'Khalifa English');
  await request(ctx.app).put(`/campaign-agreements/${k.id}`).set(ctx.auth).send({});
  await request(ctx.app).put(`/companies/${ctx.company.id}/agreement-terms`).set(ctx.auth).send({ terms: '' });
  const reset = of(await list(ctx), ctx.khalifa);
  assert.deepEqual([reset.terms, reset.termsEn], [DEFAULT_AGREEMENT_TERMS, DEFAULT_AGREEMENT_TERMS_EN]);
});

test('sending freezes the agreement; the influencer accepts it from the link with their name', async () => {
  const ctx = build();
  const k = of(await list(ctx), ctx.khalifa);
  const closed = await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: 'Khalifa' });
  assert.equal(closed.status, 409, 'a draft is not open for a reply');
  const sent = await request(ctx.app).post(`/campaign-agreements/${k.id}/status`).set(ctx.auth).send({ status: 'sent' });
  assert.equal(sent.body.status, 'sent');
  assert.ok(sent.body.sentAt);
  // Later campaign changes do not touch what was sent, and the text cannot be edited.
  ctx.store.updateCampaignDeliverable(ctx.reel.id, { cost: 999 });
  assert.equal(of(await list(ctx), ctx.khalifa).fee, 400);
  assert.equal((await request(ctx.app).put(`/campaign-agreements/${k.id}`).set(ctx.auth).send({ terms: 'x' })).status, 409);
  const page = await request(ctx.app).get(`/public/agreements/${k.id}`);
  assert.equal(page.status, 200);
  assert.deepEqual([page.body.fee, page.body.influencerName, page.body.status], [400, 'Khalifa Al Balushi', 'sent']);
  assert.equal(page.body.contactId, undefined, 'the public page carries no internal ids');
  assert.equal((await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: ' ', signature: SIG })).status, 400);
  assert.equal((await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: 'Khalifa Al Balushi' })).status, 400, 'a drawn signature is needed');
  assert.equal(page.body.needsCode, false, 'no WhatsApp connected: no code to send');
  const ok = await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: 'Khalifa Al Balushi', signature: SIG });
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.status, ok.body.acceptedName], ['accepted', 'Khalifa Al Balushi']);
  assert.ok(ok.body.acceptedAt);
  assert.deepEqual([ok.body.signature.image, ok.body.signature.verified], [SIG, false]);
  assert.match(ok.body.signature.hash, /^[0-9a-f]{64}$/);
  assert.equal((await request(ctx.app).post(`/public/agreements/${k.id}/decline`).send({})).status, 409, 'one answer only');
  // Back to draft follows the campaign again and clears the answer.
  const draft = await request(ctx.app).post(`/campaign-agreements/${k.id}/status`).set(ctx.auth).send({ status: 'draft' });
  assert.deepEqual([draft.body.status, draft.body.fee, draft.body.acceptedAt, draft.body.sentAt], ['draft', 1099, undefined, undefined]);
});

test('an influencer can decline with a reason; a sent agreement stays even if the person leaves', async () => {
  const ctx = build();
  const s = of(await list(ctx), ctx.sara);
  await request(ctx.app).post(`/campaign-agreements/${s.id}/status`).set(ctx.auth).send({ status: 'sent' });
  const no = await request(ctx.app).post(`/public/agreements/${s.id}/decline`).send({ reason: 'busy that week' });
  assert.equal(no.body.status, 'declined');
  ctx.store.updateCampaignDeliverable(ctx.saraReel.id, { status: 'Cancelled' });
  const kept = of(await list(ctx), ctx.sara);
  assert.deepEqual([kept.status, kept.declineReason], ['declined', 'busy that week']);
  assert.equal((await request(ctx.app).get('/public/agreements/nope')).status, 404);
});

test('sending by WhatsApp: PDF of the agreement page plus the accept link, and the draft becomes sent', async () => {
  const ctx = build();
  ctx.store.upsertWhatsappInstance(ctx.company.id, { idInstance: '1101', apiToken: 'green-token' });
  const rendered = [];
  setDocumentPdfRenderer(async (opts) => { rendered.push(opts.url); return FAKE_PDF; });
  const sentFiles = [];
  setGreenFetch(async (url, init) => {
    const fields = {};
    for (const [k, v] of init.body.entries()) fields[k] = typeof v === 'string' ? v : { name: v.name };
    sentFiles.push(fields);
    return new Response(JSON.stringify({ idMessage: 'G-1' }), { status: 200 });
  });
  const k = of(await list(ctx), ctx.khalifa);
  const res = await request(ctx.app).post(`/companies/${ctx.company.id}/whatsapp/send-document`).set(ctx.auth).send({ kind: 'agreement', id: k.id });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(rendered[0], new RegExp(`/agreement/${k.id}\\?lang=ar&print=1$`));
  assert.equal(sentFiles[0].chatId, '96891111111@c.us', 'to the influencer');
  assert.equal(sentFiles[0].fileName, 'Agreement-Khalifa-Al-Balushi.pdf');
  assert.match(sentFiles[0].caption, new RegExp(`/agreement/${k.id}\\?lang=ar`));
  assert.match(sentFiles[0].caption, /Nizwa opening/);
  assert.equal(of(await list(ctx), ctx.khalifa).status, 'sent');
});

test('signing with a WhatsApp code: code to their number, wrong code refused, drawn signature and proof kept, signed copy sent', async () => {
  const ctx = build();
  ctx.store.upsertWhatsappInstance(ctx.company.id, { idInstance: '1101', apiToken: 'green-token' });
  setDocumentPdfRenderer(async () => FAKE_PDF);
  const texts = [];
  const files = [];
  setGreenFetch(async (url, init) => {
    if (typeof init.body === 'string') texts.push(JSON.parse(init.body));
    else files.push(Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : v.name])));
    return new Response(JSON.stringify({ idMessage: 'G-1' }), { status: 200 });
  });
  const k = of(await list(ctx), ctx.khalifa);
  await request(ctx.app).post(`/campaign-agreements/${k.id}/status`).set(ctx.auth).send({ status: 'sent' });
  const page = await request(ctx.app).get(`/public/agreements/${k.id}`);
  assert.deepEqual([page.body.needsCode, page.body.codeTo], [true, '+968 •••• 1111']);
  assert.equal((await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: 'Khalifa', signature: SIG })).status, 400, 'ask for a code first');

  const sent = await request(ctx.app).post(`/public/agreements/${k.id}/code`).send({});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(texts[0].chatId, '96891111111@c.us', 'the code goes to the influencer');
  const code = texts[0].message.match(/(\d{6})/)[1];
  assert.equal((await request(ctx.app).post(`/public/agreements/${k.id}/code`).send({})).status, 429, 'one code a minute');
  const raw = ctx.store.db.prepare('SELECT otpHash FROM campaign_agreements WHERE id = ?').get(k.id);
  assert.ok(raw.otpHash && !raw.otpHash.includes(code), 'only a hash of the code is kept');

  const wrong = await request(ctx.app).post(`/public/agreements/${k.id}/accept`).send({ name: 'Khalifa', signature: SIG, code: code === '111111' ? '222222' : '111111' });
  assert.equal(wrong.status, 400);
  const ok = await request(ctx.app).post(`/public/agreements/${k.id}/accept`).set('User-Agent', 'TestPhone/1.0').send({ name: 'Khalifa Al Balushi', signature: SIG, code });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.status, ok.body.signature.verified, ok.body.signature.phone, ok.body.signature.userAgent], ['accepted', true, '+968 •••• 1111', 'TestPhone/1.0']);
  assert.equal(ctx.store.db.prepare('SELECT otpHash FROM campaign_agreements WHERE id = ?').get(k.id).otpHash, null, 'the code is gone once used');
  // Their signed copy goes out on WhatsApp in the background.
  for (let i = 0; i < 50 && !files.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(files[0]?.chatId, '96891111111@c.us');
  // Back to draft drops the signature with the answer.
  const draft = await request(ctx.app).post(`/campaign-agreements/${k.id}/status`).set(ctx.auth).send({ status: 'draft' });
  assert.equal(draft.body.signature, undefined);
});

test('deliverables: free on purpose is not a missing cost; shooting date and place; proposal notes', async () => {
  const ctx = build();
  const free = await request(ctx.app).post(`/campaigns/${ctx.campaign.id}/deliverables`).set(ctx.auth).send({
    title: 'Gifted reel', price: 200, fulfillment: 'External', vendorContactId: ctx.sara.id, noCost: true,
    shootDate: '2026-12-21T09:30:00.000Z', shootPlace: 'Studio',
  });
  assert.equal(free.status, 201, JSON.stringify(free.body));
  assert.deepEqual([free.body.noCost, free.body.shootPlace, free.body.shootDate], [true, 'Studio', '2026-12-21T09:30:00.000Z']);
  const health = ctx.store.campaignHealth([ctx.store.getCrmCampaignById(ctx.campaign.id)])[0];
  assert.equal(health.missingCost, 0, 'free on purpose');
  const cleared = await request(ctx.app).put(`/campaign-deliverables/${free.body.id}`).set(ctx.auth).send({ shootDate: null, shootPlace: '', contentUrl: 'https://instagram.com/p/x', notes: 'ok' });
  assert.deepEqual([cleared.body.shootDate, cleared.body.shootPlace, cleared.body.contentUrl], [undefined, undefined, 'https://instagram.com/p/x']);
  const noLink = await request(ctx.app).put(`/campaign-deliverables/${free.body.id}`).set(ctx.auth).send({ contentUrl: '', notes: '' });
  assert.deepEqual([noLink.body.contentUrl, noLink.body.notes], [undefined, undefined]);
  const priced = await request(ctx.app).put(`/campaign-deliverables/${free.body.id}`).set(ctx.auth).send({ noCost: false });
  assert.equal(priced.body.noCost, false);
  assert.equal(ctx.store.campaignHealth([ctx.store.getCrmCampaignById(ctx.campaign.id)])[0].missingCost, 1);

  const notes = await request(ctx.app).put(`/campaigns/${ctx.campaign.id}`).set(ctx.auth).send({ proposalNotes: 'Prices valid 14 days' });
  assert.equal(notes.body.proposalNotes, 'Prices valid 14 days');
  const gone = await request(ctx.app).put(`/campaigns/${ctx.campaign.id}`).set(ctx.auth).send({ proposalNotes: '' });
  assert.equal(gone.body.proposalNotes, undefined);
});
