import { describe, expect, it } from 'vitest';
import {
  CHAT_ENDPOINT,
  FALLBACK_MODELS,
  PITCH_MODEL,
  PollinationsError,
  SKETCH_MODEL,
  chatCompletion,
  describeError,
  estimateCost,
  estimateGameCost,
  estimateRoundCost,
  fetchTextModels,
  formatUsd,
  juryMaxTokens,
  requestJury,
  resolveModel,
  type ChatMessage,
} from './api';
import type { Brief, Entry, Player } from './game';

const KEY = 'sk_pk_test_only_not_a_real_key';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function completion(content: string, options: { model?: string; prompt?: number; completion?: number } = {}) {
  return jsonResponse(200, {
    id: 'chatcmpl-test',
    model: options.model ?? 'mock/model',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: options.prompt ?? 300,
      completion_tokens: options.completion ?? 120,
      total_tokens: (options.prompt ?? 300) + (options.completion ?? 120),
    },
  });
}

interface FetchCall {
  url: string | URL | Request;
  method: string | undefined;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

function recordingFetch(handler: (call: FetchCall, index: number) => Promise<Response> | Response) {
  const calls: FetchCall[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const call: FetchCall = {
      url: input,
      method: init?.method,
      headers,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const PLAYERS: Player[] = [
  { id: 'p1', name: 'Mira' },
  { id: 'p2', name: 'Sam' },
];

const PITCH: Brief = {
  id: 'p-monday',
  kind: 'pitch',
  title: 'Ten Percent Less Monday',
  prompt: 'Name and pitch a gadget that makes Mondays 10% less Monday.',
};

const SKETCH: Brief = {
  id: 's-snooze',
  kind: 'sketch',
  title: 'The Snooze Machine',
  prompt: 'Draw a machine that gets you out of bed with maximum drama.',
};

const PITCH_ENTRIES: Entry[] = [
  { playerId: 'p1', kind: 'pitch', text: 'The Monday Muffler: one squirt and Mondays go quiet.' },
  { playerId: 'p2', kind: 'pitch', text: 'Later-o-Matic: snooze for the whole street.' },
];

const SKETCH_ENTRIES: Entry[] = [
  { playerId: 'p1', kind: 'sketch', imageDataUrl: 'data:image/jpeg;base64,AAAA' },
  { playerId: 'p2', kind: 'sketch', imageDataUrl: 'data:image/jpeg;base64,BBBB' },
];

const GOOD_REPLY = JSON.stringify({
  results: [
    { id: 'p1', fit: 8, craft: 7, spark: 9, verdict: 'Chaotic genius', reason: 'The muffler on the alarm clock is a clear, funny idea.' },
    { id: 'p2', fit: 6, craft: 6, spark: 5, verdict: 'Solid', reason: 'The street-wide snooze is a good gag, a bit wordy.' },
  ],
});

const MESSAGES: ChatMessage[] = [{ role: 'user', content: 'Say hello.' }];

describe('chatCompletion transport', () => {
  it('sends one OpenAI-compatible request with bearer auth and the jury options', async () => {
    const { impl, calls } = recordingFetch(() =>
      completion('{"results":[]}', { model: 'openai/gpt-6-luna', prompt: 321, completion: 45 }),
    );
    const result = await chatCompletion({
      apiKey: KEY,
      model: PITCH_MODEL,
      messages: MESSAGES,
      maxTokens: 700,
      reasoningEffort: 'none',
      responseFormat: 'json_object',
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(CHAT_ENDPOINT);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0].headers['content-type']).toBe('application/json');
    expect(calls[0].body).toMatchObject({
      model: PITCH_MODEL,
      messages: MESSAGES,
      max_tokens: 700,
      reasoning_effort: 'none',
      response_format: { type: 'json_object' },
    });
    expect(result).toEqual({
      content: '{"results":[]}',
      usage: { promptTokens: 321, completionTokens: 45 },
      model: 'openai/gpt-6-luna',
    });
  });

  it('retries once on a server error, then succeeds', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0 ? jsonResponse(503, { error: { message: 'upstream down' } }) : completion('ok'),
    );
    const result = await chatCompletion({ apiKey: KEY, model: PITCH_MODEL, messages: MESSAGES, fetchImpl: impl });
    expect(calls).toHaveLength(2);
    expect(result.content).toBe('ok');
  });

  it('does not retry an auth error', async () => {
    const { impl, calls } = recordingFetch(() => jsonResponse(401, { error: { message: 'Missing key' } }));
    await expect(
      chatCompletion({ apiKey: KEY, model: PITCH_MODEL, messages: MESSAGES, fetchImpl: impl }),
    ).rejects.toMatchObject({ kind: 'auth', status: 401 });
    expect(calls).toHaveLength(1);
  });

  it('maps HTTP errors to friendly kinds', async () => {
    const cases: Array<[number, string, string]> = [
      [402, '{"error":{"message":"INSUFFICIENT_BALANCE"}}', 'balance'],
      [403, '{"error":{"message":"forbidden"}}', 'permission'],
      [404, '{"error":{"message":"no such model"}}', 'model'],
      [400, '{"error":{"message":"Request blocked by content_policy_violation"}}', 'policy'],
      [422, '{"error":{"message":"content policy violation"}}', 'policy'],
      [418, 'teapot', 'unknown'],
    ];
    for (const [status, text, kind] of cases) {
      const { impl, calls } = recordingFetch(() => new Response(text, { status }));
      await expect(
        chatCompletion({ apiKey: KEY, model: PITCH_MODEL, messages: MESSAGES, fetchImpl: impl }),
      ).rejects.toMatchObject({ kind, status });
      expect(calls).toHaveLength(1);
    }
  });

  it('retries a truncated reply with a doubled token budget', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0
        ? jsonResponse(400, { error: { message: 'output_token_limit_exceeded' } })
        : completion('{"results":[]}'),
    );
    const result = await chatCompletion({
      apiKey: KEY,
      model: PITCH_MODEL,
      messages: MESSAGES,
      maxTokens: 500,
      fetchImpl: impl,
    });
    expect(result.content).toBe('{"results":[]}');
    expect(calls).toHaveLength(2);
    expect(calls[0].body?.max_tokens).toBe(500);
    expect(calls[1].body?.max_tokens).toBe(1000);
  });

  it('retries a plain 400 once without the optional parameters', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0
        ? jsonResponse(400, { error: { message: 'reasoning_effort is not supported for this model' } })
        : completion(GOOD_REPLY),
    );
    const result = await chatCompletion({
      apiKey: KEY,
      model: PITCH_MODEL,
      messages: MESSAGES,
      maxTokens: 700,
      reasoningEffort: 'none',
      responseFormat: 'json_object',
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toMatchObject({
      reasoning_effort: 'none',
      response_format: { type: 'json_object' },
    });
    expect(calls[1].body?.reasoning_effort).toBeUndefined();
    expect(calls[1].body?.response_format).toBeUndefined();
    expect(calls[1].body?.max_tokens).toBe(700);
    expect(result.content).toBe(GOOD_REPLY);
  });

  it('retries a finish_reason "length" reply with a bigger budget', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0
        ? jsonResponse(200, {
            choices: [{ message: { content: '{"results":[{"id"' }, finish_reason: 'length' }],
            usage: { prompt_tokens: 10, completion_tokens: 500 },
          })
        : completion(GOOD_REPLY),
    );
    const result = await chatCompletion({
      apiKey: KEY,
      model: PITCH_MODEL,
      messages: MESSAGES,
      maxTokens: 600,
      fetchImpl: impl,
    });
    expect(calls[1].body?.max_tokens).toBe(1200);
    expect(result.content).toBe(GOOD_REPLY);
  });

  it('calls a network failure a network error after the retry', async () => {
    const { impl, calls } = recordingFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(
      chatCompletion({ apiKey: KEY, model: PITCH_MODEL, messages: MESSAGES, fetchImpl: impl }),
    ).rejects.toMatchObject({ kind: 'network', retryable: true });
    expect(calls).toHaveLength(2);
  });

  it('retries an empty reply once', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0
        ? jsonResponse(200, { choices: [{ message: { content: '   ' }, finish_reason: 'stop' }] })
        : completion('now with words'),
    );
    const result = await chatCompletion({ apiKey: KEY, model: PITCH_MODEL, messages: MESSAGES, fetchImpl: impl });
    expect(calls).toHaveLength(2);
    expect(result.content).toBe('now with words');
  });

  it('stops when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    const { impl } = recordingFetch(() => completion('never'));
    await expect(
      chatCompletion({
        apiKey: KEY,
        model: PITCH_MODEL,
        messages: MESSAGES,
        fetchImpl: impl,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ kind: 'aborted' });
  });
});

describe('requestJury', () => {
  it('judges a pitch round with the text model in one batched request', async () => {
    const { impl, calls } = recordingFetch(() =>
      completion(GOOD_REPLY, { model: 'openai/gpt-6-luna', prompt: 340, completion: 90 }),
    );
    const result = await requestJury({
      apiKey: KEY,
      brief: PITCH,
      players: PLAYERS,
      entries: PITCH_ENTRIES,
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].body?.model).toBe(PITCH_MODEL);
    expect(calls[0].body?.response_format).toEqual({ type: 'json_object' });
    const messages = calls[0].body?.messages as ChatMessage[];
    expect(messages).toHaveLength(2);
    expect(typeof messages[1].content).toBe('string');
    expect(messages[1].content as string).toContain('The Monday Muffler');
    expect(result.calls).toBe(1);
    expect(result.usage).toEqual({ promptTokens: 340, completionTokens: 90 });
    expect(result.scores).toHaveLength(2);
    expect(result.scores[0]).toMatchObject({ playerId: 'p1', fit: 8, craft: 7, spark: 9 });
  });

  it('judges a sketch round with the vision model and inline images', async () => {
    const { impl, calls } = recordingFetch(() =>
      completion(GOOD_REPLY, { model: 'openai/gpt-5.4-nano', prompt: 1400, completion: 110 }),
    );
    const result = await requestJury({
      apiKey: KEY,
      brief: SKETCH,
      players: PLAYERS,
      entries: SKETCH_ENTRIES,
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].body?.model).toBe(SKETCH_MODEL);
    const messages = calls[0].body?.messages as ChatMessage[];
    const parts = messages[1].content;
    expect(Array.isArray(parts)).toBe(true);
    if (Array.isArray(parts)) {
      const images = parts.filter((part) => part.type === 'image_url');
      expect(images).toHaveLength(2);
      expect(images[0]).toEqual({
        type: 'image_url',
        image_url: { url: 'data:image/jpeg;base64,AAAA' },
      });
    }
    expect(result.usage).toEqual({ promptTokens: 1400, completionTokens: 110 });
    expect(result.scores[1].reason).toContain('street-wide snooze');
  });

  it('asks once more when the first reply cannot be parsed, and sums the usage', async () => {
    const { impl, calls } = recordingFetch((_call, index) =>
      index === 0
        ? completion('I think they are all lovely!', { prompt: 300, completion: 20 })
        : completion(GOOD_REPLY, { prompt: 300, completion: 80 }),
    );
    const result = await requestJury({
      apiKey: KEY,
      brief: PITCH,
      players: PLAYERS,
      entries: PITCH_ENTRIES,
      fetchImpl: impl,
    });
    expect(calls).toHaveLength(2);
    expect(result.calls).toBe(2);
    expect(result.usage).toEqual({ promptTokens: 600, completionTokens: 100 });
    expect(result.scores).toHaveLength(2);
  });

  it('throws a format error when both replies are unreadable', async () => {
    const { impl, calls } = recordingFetch(() => completion('still not JSON'));
    await expect(
      requestJury({ apiKey: KEY, brief: PITCH, players: PLAYERS, entries: PITCH_ENTRIES, fetchImpl: impl }),
    ).rejects.toMatchObject({ kind: 'format' });
    expect(calls).toHaveLength(2);
  });

  it('keeps auth errors as auth errors (no format retry)', async () => {
    const { impl, calls } = recordingFetch(() => jsonResponse(401, { error: { message: 'expired key' } }));
    await expect(
      requestJury({ apiKey: KEY, brief: PITCH, players: PLAYERS, entries: PITCH_ENTRIES, fetchImpl: impl }),
    ).rejects.toBeInstanceOf(PollinationsError);
    expect(calls).toHaveLength(1);
  });
});

describe('models, prices and fallbacks', () => {
  it('loads chat models from /text/models and keeps non-chat entries out', async () => {
    const { impl, calls } = recordingFetch(() =>
      jsonResponse(200, [
        {
          name: 'openai/gpt-5.4-nano',
          title: 'GPT-5.4 Nano',
          category: 'text',
          paid_only: false,
          pricing: { promptTextTokens: '0.00000015', completionTextTokens: '0.0000009375' },
          supported_endpoints: ['/v1/chat/completions'],
        },
        {
          name: 'paid/only-model',
          title: 'Paid Only',
          category: 'text',
          paid_only: true,
          pricing: { promptTextTokens: '0.001', completionTextTokens: '0.002' },
          supported_endpoints: ['/v1/chat/completions'],
        },
        {
          name: 'not/a-chat-model',
          title: 'Embeddings',
          category: 'text',
          pricing: {},
          supported_endpoints: ['/v1/embeddings'],
        },
      ]),
    );
    const models = await fetchTextModels(impl);
    expect(calls[0].url).toBe('https://gen.pollinations.ai/text/models');
    expect(models).toHaveLength(2);
    expect(models[0]).toMatchObject({ name: 'openai/gpt-5.4-nano', paidOnly: false, promptPrice: 0.00000015 });
    expect(models[1]).toMatchObject({ name: 'paid/only-model', paidOnly: true });
  });

  it('falls back to the built-in non-paid models when the list fails or has no prices', async () => {
    const failing = (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch;
    await expect(fetchTextModels(failing)).rejects.toThrow(/Model list failed/);
    const fallbackSketch = resolveModel([], SKETCH_MODEL);
    const fallbackPitch = resolveModel([], PITCH_MODEL);
    expect(fallbackSketch).toMatchObject({ paidOnly: false, promptPrice: 0.00000015 });
    expect(fallbackPitch).toMatchObject({ paidOnly: false, promptPrice: 0.000000075 });
    const liveWithoutPrices = [{ ...FALLBACK_MODELS[0], promptPrice: null, completionPrice: null }];
    expect(resolveModel(liveWithoutPrices, SKETCH_MODEL)).toEqual(FALLBACK_MODELS[0]);
  });

  it('estimates cost from usage and formats small amounts', async () => {
    const model = resolveModel([], PITCH_MODEL);
    const cost = estimateCost(model, { promptTokens: 400, completionTokens: 200 });
    expect(cost).toBeCloseTo(400 * 0.000000075 + 200 * 0.000000375, 12);
    expect(estimateCost(model, null)).toBeNull();
    expect(formatUsd(0)).toBe('$0');
    expect(formatUsd(0.0043)).toBe('$0.0043');
    expect(formatUsd(0.0123)).toBe('$0.01');
    expect(formatUsd(0.00001)).toBe('< $0.0001');
  });

  it('estimates a full game as a small upper bound', () => {
    const estimate = estimateGameCost(3, FALLBACK_MODELS);
    expect(estimate).not.toBeNull();
    expect(estimate as number).toBeGreaterThan(0);
    expect(estimate as number).toBeLessThan(0.05);
    expect(estimateGameCost(8, FALLBACK_MODELS) as number).toBeLessThan(0.15);
    expect(juryMaxTokens(2)).toBe(420 + 280);
    expect(juryMaxTokens(8)).toBe(420 + 140 * 8);
    expect(juryMaxTokens(20)).toBe(1600);
    const roundCost = estimateRoundCost('sketch', 3, resolveModel([], SKETCH_MODEL));
    expect(roundCost as number).toBeGreaterThan(0);
  });
});

describe('friendly errors', () => {
  it('turns error kinds into a title, a body and an action', () => {
    expect(describeError(new PollinationsError('auth', 'x'))).toMatchObject({
      title: 'Connection needed',
      action: 'reconnect',
    });
    expect(describeError(new PollinationsError('balance', 'x'))).toMatchObject({
      title: 'Balance too low',
      action: 'retry',
    });
    expect(describeError(new PollinationsError('format', 'x'))).toMatchObject({
      title: 'Unclear verdict',
      action: 'retry',
    });
    expect(describeError(new PollinationsError('rate', 'x')).title).toBe('Pollinations is busy');
    expect(describeError(new PollinationsError('policy', 'x')).title).toBe('Safety filter');
    expect(describeError(new Error('boom')).title).toBe('Something went wrong');
  });
});
