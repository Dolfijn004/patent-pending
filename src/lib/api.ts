/**
 * Pollinations API client. This is the only backend Patent Pending talks to.
 * The bearer token is the player's own short-lived key from <polli-connect>.
 */

import type { Brief, Entry, JuryScore, Player, RoundKind, TokenUsage } from './game';
import { JuryFormatError, buildJuryMessages, parseJuryReply } from './jury';

export const POLLINATIONS_ORIGIN = 'https://gen.pollinations.ai';
export const CHAT_ENDPOINT = `${POLLINATIONS_ORIGIN}/v1/chat/completions`;
export const TEXT_MODELS_ENDPOINT = `${POLLINATIONS_ORIGIN}/text/models`;

/** Vision model for drawing rounds. Verified paid_only: false on /text/models. */
export const SKETCH_MODEL = 'openai/gpt-5.4-nano';
/** Text model for pitch rounds. Verified paid_only: false on /text/models. */
export const PITCH_MODEL = 'openai/gpt-6-luna';

/** Pricing and titles used if the live model list cannot be loaded. Both are non-paid. */
export const FALLBACK_MODELS: readonly TextModel[] = [
  {
    name: SKETCH_MODEL,
    title: 'GPT-5.4 Nano',
    paidOnly: false,
    promptPrice: 0.00000015,
    completionPrice: 0.0000009375,
    contextLength: 400000,
  },
  {
    name: PITCH_MODEL,
    title: 'GPT-6 Luna',
    paidOnly: false,
    promptPrice: 0.000000075,
    completionPrice: 0.000000375,
    contextLength: 1050000,
  },
];

export interface TextModel {
  name: string;
  title: string;
  paidOnly: boolean;
  promptPrice: number | null;
  completionPrice: number | null;
  contextLength: number | null;
}

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type MessageContent = string | MessagePart[];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: MessageContent;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResult {
  content: string;
  usage: ChatUsage | null;
  model: string;
}

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

export type ErrorKind =
  | 'auth'
  | 'balance'
  | 'permission'
  | 'model'
  | 'policy'
  | 'rate'
  | 'server'
  | 'network'
  | 'truncated'
  | 'timeout'
  | 'format'
  | 'aborted'
  | 'unknown';

export class PollinationsError extends Error {
  kind: ErrorKind;
  status?: number;
  retryable: boolean;

  constructor(kind: ErrorKind, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'PollinationsError';
    this.kind = kind;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapHttpError(status: number, apiMessage: string): PollinationsError {
  const detail = apiMessage ? ` (${apiMessage})` : '';
  if (status === 401) {
    return new PollinationsError('auth', 'Your Pollinations connection is missing or has expired.', { status });
  }
  if (status === 402) {
    return new PollinationsError(
      'balance',
      `Your Pollinations balance is too low for this round.${detail} Top up or pick a model your quest credit can pay for, then ask the jury again.`,
      { status },
    );
  }
  if (status === 403) {
    return new PollinationsError(
      'permission',
      `Your Pollinations key is not allowed to use this model.${detail} Reconnect and allow text models, then try again.`,
      { status },
    );
  }
  if (status === 404) {
    return new PollinationsError('model', `This model is not available right now.${detail}`, { status });
  }
  if (status === 400 && /output_token_limit_exceeded/i.test(apiMessage)) {
    return new PollinationsError('truncated', 'The model ran out of token budget before it finished its reply.', {
      status,
      retryable: true,
    });
  }
  if ((status === 400 || status === 422) && /content[_ ]policy|safety|blocked/i.test(apiMessage)) {
    return new PollinationsError(
      'policy',
      'The Pollinations safety filter blocked this round. Change the entry that triggered it and ask the jury again.',
      { status },
    );
  }
  if (status === 429) {
    return new PollinationsError('rate', 'Pollinations is busy right now (rate limit).', { status, retryable: true });
  }
  if (status >= 500) {
    return new PollinationsError('server', `The Pollinations service had a problem (HTTP ${status}).`, {
      status,
      retryable: true,
    });
  }
  return new PollinationsError('unknown', `The request failed (HTTP ${status})${detail}.`, { status });
}

function parseApiMessage(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const err = parsed.error as Record<string, unknown> | string | undefined;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object' && typeof err.message === 'string') return err.message;
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // Not JSON; use the raw text.
  }
  return bodyText.slice(0, 200);
}

function normalizeUsage(raw: unknown): ChatUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  const prompt = Number(u.prompt_tokens ?? u.input_tokens ?? NaN);
  const completion = Number(u.completion_tokens ?? u.output_tokens ?? NaN);
  if (!Number.isFinite(prompt) || !Number.isFinite(completion)) return null;
  return { promptTokens: Math.max(0, prompt), completionTokens: Math.max(0, completion) };
}

export interface ChatRequest {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  /** Ask reasoning models to skip or limit thinking. "none" keeps jury replies cheap and fast. */
  reasoningEffort?: ReasoningEffort;
  /** Ask for a JSON object reply ({"type":"json_object"}). */
  responseFormat?: 'json_object';
  /** Per-attempt timeout in milliseconds. Defaults to REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export const REQUEST_TIMEOUT_MS = 40_000;
const MAX_TOKEN_CAP = 4_000;

/**
 * One chat-completion request to Pollinations.
 * Retries once on rate limits, server errors, network failures, timeouts, empty
 * replies, and replies cut short by the token budget. A truncated reply is
 * retried with a larger max_tokens, so the retry body is never byte-identical
 * to the one that failed. A plain HTTP 400 is retried once without the optional
 * reasoning_effort / response_format fields, in case a model rejects them.
 */
export async function chatCompletion(request: ChatRequest): Promise<ChatResult> {
  const doFetch = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let maxTokens = request.maxTokens;
  let optionalParams = true;

  const buildPayload = (): Record<string, unknown> => {
    const payload: Record<string, unknown> = {
      model: request.model,
      messages: request.messages,
    };
    if (maxTokens !== undefined) payload.max_tokens = maxTokens;
    if (optionalParams && request.reasoningEffort !== undefined) payload.reasoning_effort = request.reasoningEffort;
    if (optionalParams && request.responseFormat !== undefined) payload.response_format = { type: request.responseFormat };
    return payload;
  };

  const growBudget = () => {
    if (maxTokens !== undefined) maxTokens = Math.min(maxTokens * 2, MAX_TOKEN_CAP);
  };

  let lastError: PollinationsError | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (request.signal?.aborted) throw new PollinationsError('aborted', 'Request cancelled.');
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeoutSignal]) : timeoutSignal;
    let response: Response;
    try {
      response = await doFetch(CHAT_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${request.apiKey}`,
        },
        body: JSON.stringify(buildPayload()),
        signal,
      });
    } catch (error) {
      if (request.signal?.aborted) throw new PollinationsError('aborted', 'Request cancelled.');
      if (timeoutSignal.aborted) {
        lastError = new PollinationsError('timeout', 'Pollinations took too long to answer.', { retryable: true });
      } else if (isAbortError(error)) {
        throw new PollinationsError('aborted', 'Request cancelled.');
      } else {
        lastError = new PollinationsError(
          'network',
          'Could not reach Pollinations. Check your internet connection.',
          { retryable: true },
        );
      }
      if (attempt === 0) {
        await sleep(600);
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const mapped = mapHttpError(response.status, parseApiMessage(text));
      const hasOptional =
        request.reasoningEffort !== undefined || request.responseFormat !== undefined;
      if (response.status === 400 && optionalParams && hasOptional && mapped.kind === 'unknown' && attempt === 0) {
        optionalParams = false;
        await sleep(400);
        continue;
      }
      if (mapped.retryable && attempt === 0) {
        lastError = mapped;
        if (mapped.kind === 'truncated') growBudget();
        await sleep(mapped.kind === 'rate' ? 1500 : 700);
        continue;
      }
      throw mapped;
    }

    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const choices = data?.choices as Array<{ message?: { content?: unknown }; finish_reason?: unknown }> | undefined;
    const choice = choices?.[0];
    if (choice?.finish_reason === 'length') {
      lastError = new PollinationsError(
        'truncated',
        'The model ran out of token budget before it finished its reply.',
        { retryable: true },
      );
      if (attempt === 0) {
        growBudget();
        continue;
      }
      throw lastError;
    }
    const content = choice?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      lastError = new PollinationsError('server', 'The model returned an empty reply.', { retryable: true });
      if (attempt === 0) continue;
      throw lastError;
    }
    return {
      content,
      usage: normalizeUsage(data?.usage),
      model: typeof data?.model === 'string' ? data.model : request.model,
    };
  }
  throw lastError ?? new PollinationsError('unknown', 'The request failed.');
}

/** Loads the public text-model list, keeping only chat-completion models. */
export async function fetchTextModels(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<TextModel[]> {
  const response = await fetchImpl(TEXT_MODELS_ENDPOINT, { signal });
  if (!response.ok) throw new Error(`Model list failed with HTTP ${response.status}`);
  const data = (await response.json()) as unknown;
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: unknown[] }).data
      : [];
  const models: TextModel[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    if (typeof m.name !== 'string') continue;
    if (m.category !== undefined && m.category !== 'text') continue;
    const endpoints = m.supported_endpoints;
    if (Array.isArray(endpoints) && !endpoints.includes('/v1/chat/completions')) continue;
    const pricing = (m.pricing ?? {}) as Record<string, unknown>;
    const toPrice = (value: unknown): number | null => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    models.push({
      name: m.name,
      title: typeof m.title === 'string' && m.title.trim() ? m.title : m.name,
      paidOnly: m.paid_only === true,
      promptPrice: toPrice(pricing.promptTextTokens),
      completionPrice: toPrice(pricing.completionTextTokens),
      contextLength: typeof m.context_length === 'number' ? m.context_length : null,
    });
  }
  if (models.length === 0) throw new Error('The model list was empty.');
  return models;
}

/** Live model info when it has prices; otherwise the built-in non-paid fallback entry. */
export function resolveModel(models: readonly TextModel[], id: string): TextModel {
  const live = models.find((m) => m.name === id);
  const fallback = FALLBACK_MODELS.find((m) => m.name === id);
  if (live && live.promptPrice !== null && live.completionPrice !== null) return live;
  if (fallback) return fallback;
  return live ?? { name: id, title: id, paidOnly: false, promptPrice: null, completionPrice: null, contextLength: null };
}

export function modelTitle(models: readonly TextModel[], id: string): string {
  return resolveModel(models, id).title;
}

/** Token ceiling for one batched jury reply. Leaves room for one item per player. */
export function juryMaxTokens(playerCount: number): number {
  return Math.min(1600, 420 + 140 * playerCount);
}

/**
 * Upper-bound estimate for one jury call, before it is made. Prompt tokens are
 * a rough guess (drawings count as image tokens); completion tokens use the
 * full max_tokens ceiling. The real cost is computed from reported usage.
 */
export function estimateRoundCost(
  kind: RoundKind,
  playerCount: number,
  model: TextModel,
): number | null {
  if (model.promptPrice === null || model.completionPrice === null) return null;
  const promptTokens = kind === 'sketch' ? 420 + 1000 * playerCount : 260 + 80 * playerCount;
  return promptTokens * model.promptPrice + juryMaxTokens(playerCount) * model.completionPrice;
}

/** Upper-bound estimate for a full 4-round game (Sketch, Pitch, Sketch, Pitch). */
export function estimateGameCost(playerCount: number, models: readonly TextModel[]): number | null {
  const sketch = estimateRoundCost('sketch', playerCount, resolveModel(models, SKETCH_MODEL));
  const pitch = estimateRoundCost('pitch', playerCount, resolveModel(models, PITCH_MODEL));
  if (sketch === null || pitch === null) return null;
  return sketch * 2 + pitch * 2;
}

/** Estimated dollar cost of a usage report for a model. Returns null when prices are unknown. */
export function estimateCost(model: TextModel | undefined, usage: TokenUsage | null): number | null {
  if (!model || !usage) return null;
  if (model.promptPrice === null || model.completionPrice === null) return null;
  return usage.promptTokens * model.promptPrice + usage.completionTokens * model.completionPrice;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0';
  if (amount < 0.0001) return '< $0.0001';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

export interface JuryRequest {
  apiKey: string;
  brief: Brief;
  players: readonly Player[];
  entries: readonly Entry[];
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface JuryResult {
  scores: JuryScore[];
  usage: TokenUsage | null;
  calls: number;
  model: string;
}

/**
 * One batched jury call per round: every entry goes into a single request, so
 * the model can compare them. If the reply cannot be parsed, asks once more.
 */
export async function requestJury(request: JuryRequest): Promise<JuryResult> {
  const kind = request.brief.kind;
  const model = kind === 'sketch' ? SKETCH_MODEL : PITCH_MODEL;
  const messages = buildJuryMessages(request.brief, request.players, request.entries);
  const expectedIds = request.players.map((player) => player.id);
  let usage: TokenUsage | null = null;
  let promptTokens = 0;
  let completionTokens = 0;
  let calls = 0;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await chatCompletion({
      apiKey: request.apiKey,
      model,
      messages,
      maxTokens: juryMaxTokens(request.players.length),
      reasoningEffort: 'none',
      responseFormat: 'json_object',
      timeoutMs: kind === 'sketch' ? 60_000 : 35_000,
      signal: request.signal,
      fetchImpl: request.fetchImpl,
    });
    calls += 1;
    if (result.usage) {
      promptTokens += result.usage.promptTokens;
      completionTokens += result.usage.completionTokens;
      usage = { promptTokens, completionTokens };
    }
    try {
      const scores = parseJuryReply(result.content, expectedIds);
      return { scores, usage, calls, model: result.model };
    } catch (error) {
      if (!(error instanceof JuryFormatError)) throw error;
      if (attempt === 1) break;
    }
  }
  throw new PollinationsError('format', 'The jury replied in an unclear way. Ask the jury again.', {
    retryable: true,
  });
}

export interface FriendlyError {
  title: string;
  body: string;
  action: 'reconnect' | 'retry' | null;
}

/** Friendly title + body + suggested action for an error shown in the UI. */
export function describeError(error: unknown): FriendlyError {
  if (error instanceof PollinationsError) {
    switch (error.kind) {
      case 'auth':
        return {
          title: 'Connection needed',
          body: 'Your Pollinations connection expired or was removed. Connect again with the button at the top, then ask the jury again.',
          action: 'reconnect',
        };
      case 'balance':
        return {
          title: 'Balance too low',
          body: 'Your Pollinations balance could not cover this round. Top up or switch to quest credit, then ask the jury again.',
          action: 'retry',
        };
      case 'permission':
        return {
          title: 'Model not allowed',
          body: 'Your Pollinations key is not allowed to use the jury model. Reconnect and allow text models, then try again.',
          action: 'reconnect',
        };
      case 'model':
        return { title: 'Model unavailable', body: error.message, action: 'retry' };
      case 'policy':
        return { title: 'Safety filter', body: error.message, action: 'retry' };
      case 'rate':
        return {
          title: 'Pollinations is busy',
          body: 'Too many requests in a short time. Wait a moment and ask the jury again.',
          action: 'retry',
        };
      case 'network':
        return { title: 'No connection', body: error.message, action: 'retry' };
      case 'truncated':
        return {
          title: 'Reply cut short',
          body: 'The jury ran out of room before it finished. Ask the jury again — the retry asks for more room.',
          action: 'retry',
        };
      case 'timeout':
        return {
          title: 'Taking too long',
          body: 'Pollinations did not answer in time. Check your connection and ask the jury again.',
          action: 'retry',
        };
      case 'format':
        return {
          title: 'Unclear verdict',
          body: 'The jury replied in a way the game could not read. Your entries are safe — ask the jury again.',
          action: 'retry',
        };
      case 'aborted':
        return { title: 'Cancelled', body: 'The request was cancelled.', action: null };
      default:
        return { title: 'Something went wrong', body: error.message, action: 'retry' };
    }
  }
  return { title: 'Something went wrong', body: 'An unexpected error happened. Ask the jury again.', action: 'retry' };
}
