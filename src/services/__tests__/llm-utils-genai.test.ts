/**
 * callLLM's Vertex path with GENAI_SDK_VERTEX on: the client is @google/genai, and the reply,
 * thought filtering, 429 retry, timeout and circuit breaker behave as on the old SDK
 * (llm-utils-retry, llm-utils-timeout). Real callLLM, vertexText and breakers; both SDKs are
 * fake classes and nothing reaches the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  genaiBuilt: vi.fn(),
  genaiGenerate: vi.fn(),
  vertexBuilt: vi.fn(),
  vertexGenerate: vi.fn(),
}));

// outbound-guard: own-refusing-mock (a fake GoogleGenAI whose model answers from the row's spy)
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: sdk.genaiGenerate, countTokens: vi.fn() };
    constructor(options: unknown) {
      sdk.genaiBuilt(options);
    }
  },
}));
// outbound-guard: own-refusing-mock (a fake VertexAI, to prove the flag-off path still uses it)
vi.mock('@google-cloud/vertexai', () => ({
  VertexAI: class {
    constructor(options: unknown) {
      sdk.vertexBuilt(options);
    }
    getGenerativeModel() {
      return { generateContent: sdk.vertexGenerate };
    }
  },
}));
// outbound-guard: own-refusing-mock (an empty OpenAI class: no key is set, so it is never built)
vi.mock('openai', () => ({ default: class {} }));

const never = (): Promise<never> => new Promise(() => {});
const genaiReply = (parts: Array<{ text: string; thought?: boolean }>, finishReason = 'STOP') => ({
  candidates: [{ finishReason, content: { parts } }],
});
const rateLimited = () =>
  new Error('ApiError: {"error":{"code":429,"message":"Quota","status":"RESOURCE_EXHAUSTED"}}');

/** callLLM loaded fresh (llm-utils caches its client), with Vertex on and GENAI_SDK_VERTEX as given. */
async function loadCallLLM(genai: 'on' | 'off') {
  vi.resetModules();
  vi.stubEnv('USE_VERTEX_AI', 'true');
  vi.stubEnv('GENAI_SDK_VERTEX', genai);
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'proj-test');
  return (await import('../llm-utils.js')).callLLM;
}

beforeEach(() => {
  for (const spy of Object.values(sdk)) spy.mockReset();
  delete process.env.OPENAI_API_KEY;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('callLLM with GENAI_SDK_VERTEX on', () => {
  it('builds the @google/genai Vertex client, not the old SDK, and returns its words', async () => {
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate.mockResolvedValue(genaiReply([{ text: '  hello  ' }]));

    expect(await callLLM('p', { maxTokens: 200, temperature: 0.2 })).toBe('hello');
    expect(sdk.vertexBuilt).not.toHaveBeenCalled();
    expect(sdk.genaiBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ vertexai: true, project: 'proj-test' })
    );
    const [sent] = sdk.genaiGenerate.mock.calls[0] as [
      { model: string; contents: unknown; config: Record<string, unknown> },
    ];
    expect(sent.contents).toEqual([{ role: 'user', parts: [{ text: 'p' }] }]);
    expect(sent.config).toMatchObject({ maxOutputTokens: 200, temperature: 0.2 });
  });

  it('builds the client on VERTEX_AI_LOCATION, not the shared GEMINI_LOCATION', async () => {
    vi.stubEnv('GEMINI_LOCATION', 'us-central1');
    vi.stubEnv('VERTEX_AI_LOCATION', 'europe-west4');
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate.mockResolvedValue(genaiReply([{ text: 'ok' }]));

    await callLLM('p');

    expect(sdk.genaiBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ vertexai: true, location: 'europe-west4' })
    );
  });

  it('keeps the minimal thinking config the old SDK sent for a gemini-3 model', async () => {
    vi.stubEnv('LLM_EXTRACTION_MODEL', 'gemini-3.5-flash');
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate.mockResolvedValue(genaiReply([{ text: 'ok' }]));

    await callLLM('p');

    const [sent] = sdk.genaiGenerate.mock.calls[0] as [{ config: Record<string, unknown> }];
    expect(sent.config.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
  });

  it('drops thought parts from the reply', async () => {
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate.mockResolvedValue(
      genaiReply([{ text: 'thinking about it', thought: true }, { text: '{"a":1}' }])
    );

    expect(await callLLM('p')).toBe('{"a":1}');
  });

  it('retries a @google/genai 429 when asked, and not by default', async () => {
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate
      .mockRejectedValueOnce(rateLimited())
      .mockResolvedValue(genaiReply([{ text: 'late' }]));
    expect(await callLLM('p')).toBeNull();
    expect(sdk.genaiGenerate).toHaveBeenCalledTimes(1);

    sdk.genaiGenerate.mockReset();
    sdk.genaiGenerate
      .mockRejectedValueOnce(rateLimited())
      .mockResolvedValue(genaiReply([{ text: 'hello' }]));
    expect(await callLLM('p', { retry429: true })).toBe('hello');
    expect(sdk.genaiGenerate).toHaveBeenCalledTimes(2);
  });

  it('gives null at the timeout when the model never answers', async () => {
    vi.useFakeTimers();
    const callLLM = await loadCallLLM('on');
    sdk.genaiGenerate.mockImplementation(never);

    const outcome = callLLM('p', { timeout: 1000 }).then((text) => ({ text }));
    await vi.advanceTimersByTimeAsync(999);
    expect(await Promise.race([outcome, Promise.resolve('still waiting')])).toBe('still waiting');
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual({ text: null });
  });

  it('opens the vertex-ai breaker after enough failures, and the next call never asks', async () => {
    const callLLM = await loadCallLLM('on');
    const { CIRCUIT_FAILURE_THRESHOLD } = await import('../../config/resilience-config.js');
    const { resetAllCircuitBreakers } = await import('../../utils/circuit-breaker.js');
    resetAllCircuitBreakers();
    sdk.genaiGenerate.mockRejectedValue(new Error('500 internal'));

    for (let i = 0; i < CIRCUIT_FAILURE_THRESHOLD; i++) {
      // eslint-disable-next-line no-await-in-loop -- each failure lands before the next call
      expect(await callLLM('p')).toBeNull();
    }
    expect(await callLLM('p')).toBeNull();
    expect(sdk.genaiGenerate).toHaveBeenCalledTimes(CIRCUIT_FAILURE_THRESHOLD);
  });
});

describe('callLLM with GENAI_SDK_VERTEX off', () => {
  it('builds the old VertexAI client and never @google/genai for this path', async () => {
    const callLLM = await loadCallLLM('off');
    sdk.vertexGenerate.mockResolvedValue({ response: genaiReply([{ text: 'old sdk' }]) });

    expect(await callLLM('p')).toBe('old sdk');
    expect(sdk.vertexBuilt).toHaveBeenCalledTimes(1);
    expect(sdk.genaiGenerate).not.toHaveBeenCalled();
  });
});
