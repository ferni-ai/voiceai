/**
 * Voice journal transcription with GENAI_SDK_VERTEX on: the Vertex client is @google/genai,
 * and the request, per-request timeouts, token count and budget behave as on the old SDK
 * (vertex-transcribe.test.ts). Both SDKs are fake classes: no test reaches Google Cloud.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  genaiBuilt: vi.fn(),
  generateContent: vi.fn(),
  countTokens: vi.fn(),
  vertexBuilt: vi.fn(),
}));

// outbound-guard: own-refusing-mock (a fake GoogleGenAI whose models answer from the row's spies)
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: sdk.generateContent, countTokens: sdk.countTokens };
    constructor(options: unknown) {
      sdk.genaiBuilt(options);
    }
  },
}));
// outbound-guard: own-refusing-mock (a fake VertexAI that only records it was built, for flag off)
vi.mock('@google-cloud/vertexai', () => ({
  VertexAI: class {
    constructor(options: unknown) {
      sdk.vertexBuilt(options);
    }
    getGenerativeModel() {
      return { generateContent: vi.fn(), countTokens: vi.fn() };
    }
  },
}));

const WORDS = 'I walked to the harbour and back';

const reply = (parts: Array<{ text: string; thought?: boolean }>) => ({
  candidates: [{ content: { parts } }],
});
const audio = (bytes = 2048): Buffer => Buffer.alloc(bytes, 7);

interface Sent {
  model: string;
  contents: Array<{
    parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }>;
  }>;
  config: Record<string, unknown>;
}
const sentGenerate = (): Sent => (sdk.generateContent.mock.calls[0] as [Sent])[0];
const sentCount = (): Sent => (sdk.countTokens.mock.calls[0] as [Sent])[0];

async function loadTranscriber() {
  return import('../vertex-transcribe.js');
}

beforeEach(() => {
  vi.resetModules();
  for (const spy of Object.values(sdk)) spy.mockReset();
  sdk.countTokens.mockResolvedValue({ totalTokens: 100 });
  vi.stubEnv('GENAI_SDK_VERTEX', 'on');
  vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'proj-test');
  vi.stubEnv('REDIS_URL', ''); // the audio budget's limiter runs in memory
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('transcribeWithVertex with GENAI_SDK_VERTEX on', () => {
  it('transcribes through @google/genai on Vertex, never the old SDK', async () => {
    sdk.generateContent.mockResolvedValue(reply([{ text: `  ${WORDS}  ` }]));
    const { transcribeWithVertex } = await loadTranscriber();

    expect(await transcribeWithVertex(audio(), 'audio/webm;codecs=opus')).toBe(WORDS);
    expect(sdk.vertexBuilt).not.toHaveBeenCalled();
    expect(sdk.genaiBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ vertexai: true, project: 'proj-test' })
    );
  });

  it('builds the client on VERTEX_AI_LOCATION, not the shared GEMINI_LOCATION', async () => {
    vi.stubEnv('GEMINI_LOCATION', 'us-central1');
    vi.stubEnv('VERTEX_AI_LOCATION', 'europe-west4');
    sdk.generateContent.mockResolvedValue(reply([{ text: WORDS }]));
    const { transcribeWithVertex } = await loadTranscriber();

    expect(await transcribeWithVertex(audio(), 'audio/webm;codecs=opus')).toBe(WORDS);
    expect(sdk.genaiBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ vertexai: true, location: 'europe-west4' })
    );
  });

  it('sends the audio inline with the instruction, the same generation settings and a 60 s request timeout', async () => {
    sdk.generateContent.mockResolvedValue(reply([{ text: WORDS }]));
    const { transcribeWithVertex, TRANSCRIBE_TIMEOUT_MS } = await loadTranscriber();

    await transcribeWithVertex(audio(), 'audio/x-wav');

    const sent = sentGenerate();
    const [inline, instruction] = sent.contents[0]?.parts ?? [];
    expect(inline?.inlineData).toEqual({ mimeType: 'audio/wav', data: audio().toString('base64') });
    expect(instruction?.text).toMatch(/verbatim/i);
    expect(sent.config).toMatchObject({
      maxOutputTokens: 8192,
      temperature: 0,
      httpOptions: { timeout: TRANSCRIBE_TIMEOUT_MS },
    });
  });

  it('drops thought parts and treats a lone [silence] as no speech', async () => {
    sdk.generateContent.mockResolvedValue(
      reply([{ text: 'listening', thought: true }, { text: '[silence]' }])
    );
    const { transcribeWithVertex } = await loadTranscriber();

    expect(await transcribeWithVertex(audio(), 'audio/webm')).toBe('');
  });

  it('gives up after the timeout even if the request never ends', async () => {
    vi.useFakeTimers();
    sdk.generateContent.mockReturnValue(new Promise(() => {}));
    const { transcribeWithVertex, TRANSCRIBE_TIMEOUT_MS } = await loadTranscriber();

    const pending = transcribeWithVertex(audio(), 'audio/webm');
    await vi.advanceTimersByTimeAsync(TRANSCRIBE_TIMEOUT_MS);

    expect(await pending).toBeNull();
  });

  it('returns null on an SDK error', async () => {
    sdk.generateContent.mockRejectedValue(new Error('PERMISSION_DENIED'));
    const { transcribeWithVertex } = await loadTranscriber();

    expect(await transcribeWithVertex(audio(), 'audio/mp4')).toBeNull();
    expect(sdk.genaiBuilt).toHaveBeenCalledTimes(1);
  });
});

describe('measureAudioTokens and the budget with GENAI_SDK_VERTEX on', () => {
  it('counts tokens with the 10 s request timeout and returns the count', async () => {
    const { measureAudioTokens, MEASURE_TIMEOUT_MS } = await loadTranscriber();

    expect(await measureAudioTokens(audio(), 'audio/webm')).toBe(100);
    const sent = sentCount();
    expect(sent.config).toEqual({ httpOptions: { timeout: MEASURE_TIMEOUT_MS } });
    expect(sent.contents[0]?.parts[0]?.inlineData?.mimeType).toBe('audio/webm');
  });

  it('refuses a clip whose count is missing, without transcribing it', async () => {
    sdk.countTokens.mockResolvedValue({});
    const { transcribeWithinBudget } = await loadTranscriber();

    expect(await transcribeWithinBudget(audio(), 'audio/webm')).toBeNull();
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });

  it('measures, then transcribes, inside the budget', async () => {
    sdk.generateContent.mockResolvedValue(reply([{ text: WORDS }]));
    const { transcribeWithinBudget } = await loadTranscriber();

    expect(await transcribeWithinBudget(audio(), 'audio/webm')).toBe(WORDS);
    expect(sdk.countTokens).toHaveBeenCalledTimes(1);
    expect(sdk.generateContent).toHaveBeenCalledTimes(1);
  });
});

describe('with GENAI_SDK_VERTEX off', () => {
  it('builds the old VertexAI client and never @google/genai', async () => {
    vi.stubEnv('GENAI_SDK_VERTEX', '');
    const { measureAudioTokens } = await loadTranscriber();

    await measureAudioTokens(audio(), 'audio/webm');

    expect(sdk.vertexBuilt).toHaveBeenCalledTimes(1);
    expect(sdk.genaiBuilt).not.toHaveBeenCalled();
  });
});
