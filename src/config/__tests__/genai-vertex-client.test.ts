/**
 * The @google/genai client behind the old Vertex SDK's shape (GENAI_SDK_VERTEX).
 * The SDK is a fake class whose models answer from spies: nothing reaches Google.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  constructed: vi.fn(),
  generateContent: vi.fn(),
  countTokens: vi.fn(),
}));

// outbound-guard: own-refusing-mock (a fake GoogleGenAI whose models answer from the row's spies)
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: sdk.generateContent, countTokens: sdk.countTokens };
    constructor(options: unknown) {
      sdk.constructed(options);
    }
  },
}));

const { createGenAIVertexClient, genaiVertexOn } = await import('../genai-vertex-client.js');

/** The old SDK's model, as the callers get it: client, then getGenerativeModel. */
const modelOf = async (model: string, options?: { timeout?: number }) =>
  (await createGenAIVertexClient('p', 'global')).getGenerativeModel({ model }, options);
/** The config the last generateContent sent, without the billing labels (their own row). */
const sentConfig = (): Record<string, unknown> => {
  const [sent] = sdk.generateContent.mock.calls.at(-1) as [{ config: Record<string, unknown> }];
  const { labels: _labels, ...rest } = sent.config;
  return rest;
};

const contents = [{ role: 'user', parts: [{ text: 'hi' }] }];
const reply = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hello' }] } }] };

beforeEach(() => {
  sdk.constructed.mockReset();
  sdk.generateContent.mockReset().mockResolvedValue(reply);
  sdk.countTokens.mockReset().mockResolvedValue({ totalTokens: 42 });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('genaiVertexOn', () => {
  it('is off when GENAI_SDK_VERTEX is unset', () => {
    expect(genaiVertexOn({})).toBe(false);
  });

  it('is on for on', () => {
    expect(genaiVertexOn({ GENAI_SDK_VERTEX: 'on' })).toBe(true);
  });
});

describe('the old SDK shape over @google/genai', () => {
  it('sends the model, contents and generationConfig as @google/genai config, reply under response', async () => {
    const model = await modelOf('gemini-3.5-flash');
    const generationConfig = {
      maxOutputTokens: 200,
      temperature: 0.2,
      thinkingConfig: { thinkingLevel: 'MINIMAL' },
    };

    const result = await model.generateContent({ contents, generationConfig });

    expect(result).toEqual({ response: reply });
    expect(sdk.generateContent).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-3.5-flash', contents })
    );
    expect(sentConfig()).toEqual(generationConfig);
  });

  it("turns the old SDK's request timeout into httpOptions.timeout on both calls", async () => {
    const model = await modelOf('m', { timeout: 60_000 });

    await model.generateContent({ contents, generationConfig: { temperature: 0 } });
    const counted = await model.countTokens({ contents });

    expect(sentConfig()).toEqual({ temperature: 0, httpOptions: { timeout: 60_000 } });
    expect(sdk.countTokens).toHaveBeenCalledWith({
      model: 'm',
      contents,
      config: { httpOptions: { timeout: 60_000 } },
    });
    expect(counted).toEqual({ totalTokens: 42 });
  });

  it('sends no httpOptions when the caller set no timeout', async () => {
    await (await modelOf('m')).generateContent({ contents });

    expect(sentConfig()).toEqual({});
  });

  it('passes an SDK error through to the caller', async () => {
    sdk.generateContent.mockRejectedValue(
      new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')
    );

    await expect((await modelOf('m')).generateContent({ contents })).rejects.toThrow(/429/);
  });
});

describe('createGenAIVertexClient', () => {
  it('builds a Vertex client on the project and location, with the pinned host', async () => {
    await createGenAIVertexClient('proj-1', 'us-central1');

    expect(sdk.constructed).toHaveBeenCalledWith({
      vertexai: true,
      project: 'proj-1',
      location: 'us-central1',
      httpOptions: { baseUrl: 'https://us-central1-aiplatform.googleapis.com/' },
    });
  });

  it('defaults to GEMINI_LOCATION', async () => {
    vi.stubEnv('GEMINI_LOCATION', 'us');
    await createGenAIVertexClient('proj-1');

    expect(sdk.constructed).toHaveBeenCalledWith(
      expect.objectContaining({
        location: 'us',
        httpOptions: { baseUrl: 'https://aiplatform.us.rep.googleapis.com/' },
      })
    );
  });

  it('labels generateContent for billing, and not countTokens', async () => {
    vi.stubEnv('GEMINI_BILLING_JOB', 'journal');
    const model = (await createGenAIVertexClient('p', 'global')).getGenerativeModel({ model: 'm' });

    await model.generateContent({ contents });
    await model.countTokens({ contents });

    const [sent] = sdk.generateContent.mock.calls[0] as [
      { config: { labels?: Record<string, string> } },
    ];
    expect(sent.config.labels).toMatchObject({ ferni_job: 'journal' });
    const [counted] = sdk.countTokens.mock.calls[0] as [{ config: Record<string, unknown> }];
    expect(counted.config).not.toHaveProperty('labels');
  });
});
