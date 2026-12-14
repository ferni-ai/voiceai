/**
 * generate(): callers that pass no `location` send exactly the request they sent
 * before the option existed (global endpoint, same body and headers); a
 * location only changes the host and path, and token counting never changes
 * what generate() returns.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const gcloud = vi.hoisted(() => ({ execFileSync: vi.fn(() => Buffer.from('tok-123\n')) }));
vi.mock('node:child_process', () => gcloud);

const { generate, tokensByModel } = await import('../vertex.js');
const { withBillingLabels } = await import('../../lib/gemini-billing-labels.mjs');

const opts = {
  model: 'gemini-test',
  system: 'Be brief.',
  contents: [{ role: 'user' as const, parts: [{ text: 'hi' }] }],
  thinkingLevel: 'MINIMAL' as const,
  json: true,
};

let calls: Array<{ url: string; init: RequestInit }>;
function answer(body: unknown) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
}

beforeEach(() => vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'proj-x'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('generate() request', () => {
  it('without a location: the pre-option global request, byte for byte', async () => {
    answer({ candidates: [{ content: { parts: [{ text: ' hello ' }] } }] });
    expect(await generate(opts)).toBe('hello');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      'https://aiplatform.googleapis.com/v1/projects/proj-x/locations/global/publishers/google/models/gemini-test:generateContent'
    );
    const before = JSON.stringify(
      withBillingLabels({
        systemInstruction: { parts: [{ text: 'Be brief.' }] },
        contents: opts.contents,
        generationConfig: {
          temperature: 0.8,
          maxOutputTokens: 400,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
          responseMimeType: 'application/json',
        },
      })
    );
    expect(calls[0]!.init.body).toBe(before);
    expect(calls[0]!.init.headers).toEqual({
      Authorization: 'Bearer tok-123',
      'Content-Type': 'application/json',
    });
  });

  it('with a location: the regional host and path, the same body', async () => {
    answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await generate(opts);
    const globalBody = calls[0]!.init.body;
    answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await generate({ ...opts, location: 'us-central1' });
    expect(calls[0]!.url).toBe(
      'https://us-central1-aiplatform.googleapis.com/v1/projects/proj-x/locations/us-central1/publishers/google/models/gemini-test:generateContent'
    );
    expect(calls[0]!.init.body).toBe(globalBody);
  });

  it('a seed rides in generationConfig; without one the body is unchanged', async () => {
    answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await generate(opts);
    const unseeded = JSON.parse(String(calls[0]?.init.body)) as {
      generationConfig: Record<string, unknown>;
    };
    answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await generate({ ...opts, seed: 42 });
    const seeded = JSON.parse(String(calls[0]?.init.body)) as typeof unseeded;
    expect(unseeded.generationConfig).not.toHaveProperty('seed');
    expect(seeded).toEqual({
      ...unseeded,
      generationConfig: { ...unseeded.generationConfig, seed: 42 },
    });
  });

  it('counts tokens from usageMetadata (thinking as output) without changing the reply', async () => {
    delete tokensByModel['gemini-count'];
    const usageMetadata = { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 2 };
    answer({ candidates: [{ content: { parts: [{ text: 'yes' }] } }], usageMetadata });
    expect(await generate({ ...opts, model: 'gemini-count' })).toBe('yes');
    answer({ candidates: [{ content: { parts: [{ text: 'no usage' }] } }] });
    expect(await generate({ ...opts, model: 'gemini-count' })).toBe('no usage');
    expect(tokensByModel['gemini-count']).toEqual({ in: 10, out: 5 });
  });
});

describe('generate() retries', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries a 429, a 5xx or a network error, then answers', async () => {
    vi.useFakeTimers();
    const reply = new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Fine.' }] } }] })
    );
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce(reply);
    vi.stubGlobal('fetch', fetch);
    const answered = generate(opts);
    await vi.runAllTimersAsync();
    expect(await answered).toBe('Fine.');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('throws on an error body, naming the model, instead of scoring an empty reply', async () => {
    answer({ error: { message: 'bad request' } });
    await expect(generate(opts)).rejects.toThrow('gemini-test: bad request');
  });

  it('reads the gcloud token once per 30 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    answer({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await generate(opts);
    const reads = gcloud.execFileSync.mock.calls.length;
    vi.setSystemTime(Date.now() + 29 * 60_000);
    await generate(opts);
    expect(gcloud.execFileSync.mock.calls.length).toBe(reads);
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await generate(opts);
    expect(gcloud.execFileSync.mock.calls.length).toBe(reads + 1);
  });

  it("is '' after the last failure, so one bad call can't sink a batch", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => new Response('', { status: 429 }));
    vi.stubGlobal('fetch', fetch);
    const never = generate(opts);
    await vi.runAllTimersAsync();
    expect(await never).toBe('');
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
