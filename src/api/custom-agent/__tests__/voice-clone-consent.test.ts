/**
 * With TWIN_VOICE_CONSENT on, a voice is cloned only under a spoken consent passed in the
 * same sitting: samples need a usable consent and are recorded against it, and the clone
 * spends that consent on exactly those samples before Cartesia is called.
 */
import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getCustomAgent, updateAgentVoice } = vi.hoisted(() => {
  // The service reads these at import: a key so the real provider path runs,
  // and no bucket so samples stay in memory for this file.
  process.env.CARTESIA_API_KEY = 'test-cartesia-key';
  delete process.env.GCS_CUSTOM_AGENT_BUCKET;
  delete process.env.GCS_VOICE_BUCKET;
  delete process.env.GOOGLE_CLOUD_PROJECT;
  return {
    getCustomAgent: vi.fn(async (_userId: string, _agentId: string) => ({
      id: 'agent-1',
      name: 'Grandpa',
      voice: undefined,
    })),
    updateAgentVoice: vi.fn(async (_userId: string, _agentId: string, _voice: unknown) => true),
  };
});
vi.mock('../../../services/custom-agent/custom-agent-persistence-service.js', () => ({
  getCustomAgent,
  updateAgentVoice,
}));

// The consent store: a map of consents by id, the real rule deciding (cloneRefusal)
const consents = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('../../../utils/firestore-utils.js', async (real) => ({
  ...(await real<object>()),
  getFirestoreDb: () => ({}),
}));
vi.mock('../../../services/stores/voice-consent-store.js', async () => {
  const { cloneRefusal } =
    await import('../../../services/custom-agent/domain/voice-consent-record.js');
  type Record_ = Parameters<typeof cloneRefusal>[0];
  return {
    firestoreVoiceConsentStore: () => ({
      sampleRefusal: async (_uid: string, id: string, agentId: string, now: number) =>
        cloneRefusal((consents.get(id) ?? null) as Record_, agentId, now),
      attachUpload: async (_uid: string, id: string, uploadId: string) => {
        consents.set(id, { ...consents.get(id), uploadId });
      },
      spendOnClone: async (
        _uid: string,
        id: string,
        agentId: string,
        uploadId: string,
        now: number
      ) => {
        const refusal = cloneRefusal((consents.get(id) ?? null) as Record_, agentId, now, uploadId);
        if (!refusal) consents.set(id, { ...consents.get(id), usedAt: now });
        return refusal;
      },
      releaseClone: async (_uid: string, id: string) => {
        consents.set(id, { ...consents.get(id), usedAt: null });
      },
      forgetReaderPrint: async (_uid: string, id: string) => {
        consents.set(id, { ...consents.get(id), speakerPrint: null });
      },
    }),
  };
});

const { handleVoiceUpload, handleVoiceClone } = await import('../voice-routes.js');

const fetchSpy = vi.fn(
  async (_url: string | URL, _init?: RequestInit) =>
    new Response(
      JSON.stringify({
        id: 'voice_real_1',
        name: 'Grandpa',
        is_public: false,
        created_at: '2026-10-13',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
);

function post(body: unknown) {
  const req = new EventEmitter() as IncomingMessage;
  req.method = 'POST';
  let status = 0;
  let raw = '';
  const res = {
    writeHead: vi.fn((code: number) => (status = code)),
    setHeader: vi.fn(),
    end: vi.fn((data?: string) => (raw = data ?? '')),
  } as unknown as ServerResponse;
  setTimeout(() => {
    req.emit('data', Buffer.from(JSON.stringify(body)));
    req.emit('end');
  }, 0);
  return { req, res, result: () => ({ status, body: raw ? JSON.parse(raw) : null }) };
}

/** About 18 s of estimated audio: over the 10 s of speech the service requires. */
const SAMPLE = Buffer.alloc(300_000, 7).toString('base64');

const cartesiaCalls = (): unknown[][] =>
  fetchSpy.mock.calls.filter(([url]) => String(url).startsWith('https://api.cartesia.ai'));

const READER_PRINT = { vector: [1, 0, 0], method: 'neural' };

const STATEMENT = {
  text: 'My name is Dana Example.',
  checkWords: ['apple', 'bridge', 'candle'],
  spokenDate: 'December 26, 2026',
  subjectName: 'Dana Example',
  creatorName: null,
};

function passedConsent(overrides: Record<string, unknown> = {}): void {
  consents.set('consent-1', {
    agentId: 'agent-1',
    statement: STATEMENT,
    status: 'verified',
    verifiedAt: Date.now() - 60_000,
    ...overrides,
  });
}

async function upload(body: Record<string, unknown>) {
  const call = post({ audio: SAMPLE, mimeType: 'audio/webm', filename: 'sample.webm', ...body });
  await handleVoiceUpload(call.req, call.res, 'u1', 'agent-1');
  return call.result();
}

async function clone(body: Record<string, unknown>) {
  const call = post({ userName: 'Dana', ...body });
  await handleVoiceClone(call.req, call.res, 'u1', 'agent-1');
  return call.result();
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubEnv('VOICE_CLONE_CREATION', 'on');
  vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
  fetchSpy.mockClear();
  updateAgentVoice.mockClear();
  consents.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('voice cloning with TWIN_VOICE_CONSENT on', () => {
  it('refuses samples without a consent, and stores nothing', async () => {
    expect(await upload({})).toEqual({ status: 403, body: { error: 'consent_required' } });
    expect(updateAgentVoice).not.toHaveBeenCalled();
  });

  it('refuses samples under a consent that has not passed, or is from an earlier sitting', async () => {
    passedConsent({ status: 'pending', verifiedAt: undefined });
    expect(await upload({ consentId: 'consent-1' })).toEqual({
      status: 403,
      body: { error: 'not_verified' },
    });
    passedConsent({ verifiedAt: Date.now() - 31 * 60 * 1000 });
    expect(await upload({ consentId: 'consent-1' })).toEqual({
      status: 403,
      body: { error: 'consent_stale' },
    });
    expect(updateAgentVoice).not.toHaveBeenCalled();
  });

  it('refuses samples under a consent given only to keep a voiceprint', async () => {
    passedConsent({ statement: { ...STATEMENT, purpose: 'voiceprint' } });
    expect(await upload({ consentId: 'consent-1' })).toEqual({
      status: 403,
      body: { error: 'no_consent' },
    });
    expect(updateAgentVoice).not.toHaveBeenCalled();
  });

  it('clones only the samples recorded under the consent, once', async () => {
    passedConsent();
    const uploaded = await upload({ consentId: 'consent-1' });
    expect(uploaded.status).toBe(200);
    expect(consents.get('consent-1')?.uploadId).toBe(uploaded.body.uploadId);

    expect(await clone({ consentId: 'consent-1', uploadId: 'upload_someone_else' })).toEqual({
      status: 403,
      body: { error: 'wrong_sample' },
    });
    expect(cartesiaCalls()).toHaveLength(0);

    const cloned = await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId });
    expect(cloned.status).toBe(200);
    expect(cartesiaCalls()).toHaveLength(1);
    // The reader's speaker print is kept no longer than the clone needs it
    expect(consents.get('consent-1')?.speakerPrint).toBeNull();

    expect(await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId })).toEqual({
      status: 403,
      body: { error: 'consent_used' },
    });
    expect(cartesiaCalls()).toHaveLength(1);
  });

  it('gives the consent back when Cartesia fails, so the same samples can be tried again', async () => {
    passedConsent({ speakerPrint: READER_PRINT });
    const uploaded = await upload({ consentId: 'consent-1' });
    vi.stubEnv('NODE_ENV', 'production'); // outside production a failed call is simulated
    fetchSpy.mockResolvedValueOnce(new Response('{"error":"busy"}', { status: 503 }));
    const failed = await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId });
    expect(failed.status).toBe(500);
    expect(cartesiaCalls()).toHaveLength(1);
    // No clone yet, so the print stays for new samples under the same consent
    expect(consents.get('consent-1')?.speakerPrint).toEqual(READER_PRINT);

    const retried = await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId });
    expect(retried.status).toBe(200);
    expect(cartesiaCalls()).toHaveLength(2);
  });

  it('keeps the consent spent when Cartesia made a voice but saving the agent failed', async () => {
    passedConsent();
    const uploaded = await upload({ consentId: 'consent-1' });
    updateAgentVoice.mockRejectedValueOnce(new Error('firestore down'));
    const failed = await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId });
    expect(failed.status).toBe(500);
    expect(cartesiaCalls()).toHaveLength(1);

    const retried = await clone({ consentId: 'consent-1', uploadId: uploaded.body.uploadId });
    expect(retried.status).toBe(403);
    expect(cartesiaCalls()).toHaveLength(1);
  });

  it('refuses a clone without a consent before calling Cartesia', async () => {
    expect(await clone({ uploadId: 'upload_1' })).toEqual({
      status: 403,
      body: { error: 'consent_required' },
    });
    expect(await clone({ consentId: 'consent-1/x/y', uploadId: 'upload_1' })).toEqual({
      status: 403,
      body: { error: 'consent_required' },
    });
    expect(cartesiaCalls()).toHaveLength(0);
  });
});
