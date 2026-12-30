import Anthropic from '@anthropic-ai/sdk';
import { staticPrompt } from './agent';
import { ModelUnavailableError, type ChatFn, type ChatMessage } from './model';

/**
 * The paid model (owner 2026-12-13): Claude Haiku 5.5 answers the assistant up
 * to a monthly spend limit; the model in AI_BASE_URL takes over when the limit
 * is reached or Claude does not answer. Text mode only: code in a ```js block,
 * the same loop and prompts as the local model.
 *
 *   AI_CLAUDE_API_KEY     turns it on. Its own name, so a developer's
 *                         ANTHROPIC_API_KEY never bills by accident.
 *   AI_MONTHLY_LIMIT_USD  spend limit per calendar month (UTC), default 20; 0 turns it off
 *   AI_CLAUDE_EFFORT      low | medium (default) | high: how much it thinks
 */
export const CLAUDE_MODEL = 'claude-haiku-5-5';
const DEFAULT_LIMIT_USD = 20;
const MAX_OUTPUT_TOKENS = 16_000;
const EFFORTS = ['low', 'medium', 'high'] as const;

export interface ClaudeConfig {
  apiKey: string;
  limitUsd: number;
  effort: (typeof EFFORTS)[number];
  timeoutMs: number;
  /** Tests point this at a local server. */
  baseUrl?: string;
}

export function claudeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ClaudeConfig | null {
  const apiKey = env.AI_CLAUDE_API_KEY?.trim();
  if (!apiKey) return null;
  const raw = env.AI_MONTHLY_LIMIT_USD?.trim();
  const asked = raw ? Number(raw) : NaN;
  // A typo ("20$") must not mean "no limit".
  const limitUsd = Number.isFinite(asked) && asked >= 0 ? asked : DEFAULT_LIMIT_USD;
  if (limitUsd === 0) return null;
  return { apiKey, limitUsd, effort: EFFORTS.find((e) => e === env.AI_CLAUDE_EFFORT?.trim()) ?? 'medium', timeoutMs: 60_000 };
}

export interface TokenUsage { input: number; cacheWrite: number; cacheRead: number; output: number }

/**
 * Cost in billionths of a dollar, so it adds up in whole numbers. Haiku 5.5 per
 * million tokens (checked 2026-12-13): input $0.10, 5-minute cache write $0.125,
 * cache read $0.01, output $0.50; five times that when the prompt passes 100K tokens.
 */
export function costNano(u: TokenUsage): number {
  const long = u.input + u.cacheWrite + u.cacheRead > 100_000 ? 5 : 1;
  return long * (u.input * 100 + u.cacheWrite * 125 + u.cacheRead * 10 + u.output * 500);
}

/** Where the spend is kept (the database), so a restart does not reset the limit. */
export interface SpendLedger {
  assistantSpendNano(month: string): number;
  addAssistantSpend(month: string, usage: TokenUsage, nano: number): void;
}

export const spendMonth = (now = new Date()): string => now.toISOString().slice(0, 7);

const NONE: TokenUsage = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };

/** Claude's shape of the conversation: system apart, no empty turns, the person first. */
function toClaude(messages: ChatMessage[]): { system: string; turns: Anthropic.MessageParam[] } {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    const text = (m.content ?? '').trim();
    if (m.role === 'system' || !text) continue;
    // A tool result only exists in old threads kept in native mode.
    turns.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: text });
  }
  while (turns[0]?.role === 'assistant') turns.shift();
  return { system, turns };
}

/** The part of the prompt that never changes is cached on its own, so every person and company shares it. */
function systemBlocks(system: string): Anthropic.TextBlockParam[] {
  const shared = staticPrompt('text');
  if (!system.startsWith(shared)) return system ? [{ type: 'text', text: system }] : [];
  const rest = system.slice(shared.length).trim();
  return [
    { type: 'text', text: shared, cache_control: { type: 'ephemeral' } },
    ...(rest ? [{ type: 'text' as const, text: rest }] : []),
  ];
}

/**
 * What running calls may still cost, per database: the chat and the paper reader
 * share one monthly limit, so they must count each other's running calls too.
 */
interface Held { nano: number; limitLogged: string }
const holds = new WeakMap<SpendLedger, Held>();
const heldFor = (ledger: SpendLedger): Held => {
  let held = holds.get(ledger);
  if (!held) { held = { nano: 0, limitLogged: '' }; holds.set(ledger, held); }
  return held;
};

export interface ClaudeRequest {
  system: Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  maxTokens: number;
  /** Cache the conversation so far; pointless for a single call. */
  cache?: boolean;
  /** The answer is JSON of exactly this shape. */
  schema?: Record<string, unknown>;
}

/** One paid call within the monthly limit. `most`: the most it could cost, held while it runs. */
export type ClaudeAsk = (request: ClaudeRequest, most: number, onText?: (piece: string) => void) => Promise<string>;

export function claudeAsk(config: ClaudeConfig, ledger: SpendLedger, log: (message: string) => void = () => {}): ClaudeAsk {
  const client = new Anthropic({ apiKey: config.apiKey, baseURL: config.baseUrl ?? 'https://api.anthropic.com', timeout: config.timeoutMs, maxRetries: 1 });
  const limitNano = config.limitUsd * 1e9;
  const held = heldFor(ledger);

  return async (request, most, onText) => {
    const month = spendMonth();
    if (ledger.assistantSpendNano(month) + held.nano + most > limitNano) {
      if (held.limitLogged !== month) { held.limitLogged = month; log(`assistant: monthly limit of $${config.limitUsd} reached for ${month}; the paid model is off until next month`); }
      throw new ModelUnavailableError('The assistant reached its spending limit for this month.');
    }
    held.nano += most;
    let started = false;
    let counted = false;
    try {
      const stream = client.messages.stream({
        model: CLAUDE_MODEL,
        max_tokens: request.maxTokens,
        ...(request.cache ? { cache_control: { type: 'ephemeral' as const } } : {}),
        system: request.system,
        messages: request.messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: config.effort, ...(request.schema ? { format: { type: 'json_schema' as const, schema: request.schema } } : {}) },
      });
      stream.on('streamEvent', () => { started = true; });
      if (onText) stream.on('text', (piece) => onText(piece));
      const message = await stream.finalMessage();
      const usage: TokenUsage = {
        input: message.usage.input_tokens,
        cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
        cacheRead: message.usage.cache_read_input_tokens ?? 0,
        output: message.usage.output_tokens,
      };
      ledger.addAssistantSpend(month, usage, costNano(usage));
      counted = true;
      // Half an answer (or half a script) is worse than none, or than the local model's whole one.
      if (message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens') {
        log(`assistant: Claude stopped early (${message.stop_reason})`);
        throw new ModelUnavailableError('The assistant could not finish this answer.');
      }
      return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    } catch (err) {
      // Cut off midway: billed, but the bill was never seen. Count the most it could be.
      if (started && !counted) ledger.addAssistantSpend(month, NONE, most);
      if (err instanceof ModelUnavailableError) throw err;
      if (err instanceof Anthropic.AnthropicError) {
        log(`assistant: Claude did not answer (${err instanceof Anthropic.APIError && err.status ? `${err.status} ` : ''}${err.name})`);
        throw new ModelUnavailableError('The assistant is not reachable right now.');
      }
      throw err;
    } finally {
      held.nano -= most;
    }
  };
}

export function claudeChat(config: ClaudeConfig, ledger: SpendLedger, log: (message: string) => void = () => {}): ChatFn {
  const ask = claudeAsk(config, ledger, log);
  return async (messages, _tools, onDelta) => {
    const { system, turns } = toClaude(messages);
    // A token is at least one byte.
    const bytes = Buffer.byteLength(system) + turns.reduce((n, t) => n + Buffer.byteLength(String(t.content)), 0);
    const most = costNano({ ...NONE, cacheWrite: bytes, output: MAX_OUTPUT_TOKENS });
    // The last turn is cached too: each step of one request re-reads the steps before it.
    return { content: await ask({ system: systemBlocks(system), messages: turns, maxTokens: MAX_OUTPUT_TOKENS, cache: true }, most, onDelta) };
  };
}

/** `first`, and `second` whenever the first is unavailable. */
export function withFallback(first: ChatFn, second: ChatFn | null): ChatFn {
  if (!second) return first;
  return async (messages, tools, onDelta) => {
    let wrote = false;
    try {
      return await first(messages, tools, onDelta && ((piece) => { wrote = true; onDelta(piece); }));
    } catch (err) {
      if (!(err instanceof ModelUnavailableError)) throw err;
      try {
        // Once part of an answer is on screen, the other model's is not appended to it: it arrives whole.
        return await second(messages, tools, wrote ? undefined : onDelta);
      } catch (other) {
        // Both are out: the first one's reason (the limit, usually) is the useful one.
        throw other instanceof ModelUnavailableError ? err : other;
      }
    }
  };
}
