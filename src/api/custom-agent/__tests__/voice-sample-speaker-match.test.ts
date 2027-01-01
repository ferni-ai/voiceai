/**
 * With TWIN_CONSENT_SPEAKER_MATCH on (and TWIN_VOICE_CONSENT), voice samples are stored
 * only when they are the voice that read the consent; the print is made only for samples
 * the consent already allows.
 */
import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getCustomAgent, updateAgentVoice, checkedSample, processVoiceUpload } = vi.hoisted(() => {
  process.env.CARTESIA_API_KEY = 'test-cartesia-key';
  delete process.env.GCS_CUSTOM_AGENT_BUCKET;
  delete process.env.GCS_VOICE_BUCKET;
  delete process.env.GOOGLE_CLOUD_PROJECT;
  return {
    getCustomAgent: vi.fn(async () => ({ id: 'agent-1', name: 'Grandpa', voice: undefined })),
    updateAgentVoice: vi.fn(async () => true),
    checkedSample: vi.fn(),
    processVoiceUpload: vi.fn(),
  };
});
vi.mock('../../../services/custom-agent/custom-agent-persistence-service.js', async (real) => ({
  ...(await real<object>()),
  getCustomAgent,
  updateAgentVoice,
}));
vi.mock('../../../services/custom-agent/checked-sample.js', () => ({ checkedSample }));
vi.mock('../../../services/custom-agent/voice-clone-service.js', async (real) => {
  const actual =
    await real<typeof import('../../../services/custom-agent/voice-clone-service.js')>();
  processVoiceUpload.mockImplementation(actual.processVoiceUpload);
  return { ...actual, processVoiceUpload };
});

// The consent store: a map of consents by id, the real rule deciding (sampleRefusal)
const consents = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('../../../utils/firestore-utils.js', async (real) => ({
  ...(await real<object>()),
  getFirestoreDb: () => ({}),
}));
vi.mock('../../../services/stores/voice-consent-store.js', async () => {
  const { sampleRefusal } =
    await import('../../../services/custom-agent/domain/voice-consent-record.js');
  type Record_ = Parameters<typeof sampleRefusal>[0];
  type Print = Parameters<typeof sampleRefusal>[3];
  return {
    firestoreVoiceConsentStore: () => ({
      sampleRefusal: async (_u: string, id: string, agentId: string, now: number, p?: Print) =>
        sampleRefusal((consents.get(id) ?? null) as Record_, agentId, now, p),
      attachUpload: async (_uid: string, id: string, uploadId: string) => {
        consents.set(id, { ...consents.get(id), uploadId });
      },
    }),
  };
});

const { handleVoiceUpload } = await import('../voice-routes.js');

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
const READER = { vector: [1, 0, 0], method: 'neural' as const };
/** The checked audio checkedSample hands back: not the upload's bytes. */
const CHECKED_WAV = Buffer.alloc(300_000, 3);
const checked = (prints: unknown[]) => ({ prints, wav: CHECKED_WAV });
/** The file the upload stored. */
const stored = () =>
  processVoiceUpload.mock.calls.at(-1)?.[1]?.[0] as {
    filename: string;
    buffer: ArrayBuffer;
    mimeType: string;
  };

async function upload() {
  const call = post({ audio: SAMPLE, mimeType: 'audio/webm', consentId: 'consent-1' });
  await handleVoiceUpload(call.req, call.res, 'u1', 'agent-1');
  return call.result();
}

function passedConsent(overrides: Record<string, unknown> = {}): void {
  consents.set('consent-1', {
    agentId: 'agent-1',
    status: 'verified',
    verifiedAt: Date.now() - 60_000,
    statement: { subjectName: 'Grandpa', creatorName: null },
    speakerPrint: READER,
    ...overrides,
  });
}

beforeEach(() => {
  vi.stubEnv('VOICE_CLONE_CREATION', 'on');
  vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
  vi.stubEnv('TWIN_CONSENT_SPEAKER_MATCH', 'on');
  checkedSample.mockReset();
  processVoiceUpload.mockClear();
  updateAgentVoice.mockClear();
  consents.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('voice samples with TWIN_CONSENT_SPEAKER_MATCH on', () => {
  it('stores samples in the voice that read the consent, as the audio that was checked', async () => {
    passedConsent();
    checkedSample.mockResolvedValueOnce(checked([{ vector: [0.9, 0.43589, 0], method: 'neural' }]));
    const uploaded = await upload();
    expect(uploaded.status).toBe(200);
    expect(checkedSample).toHaveBeenCalledWith(Buffer.from(SAMPLE, 'base64'));
    expect(consents.get('consent-1')?.uploadId).toBe(uploaded.body.uploadId);
    // The upload itself is never kept: what is cloned is what was checked
    expect(stored().mimeType).toBe('audio/wav');
    expect(stored().filename).toMatch(/\.wav$/);
    expect(Buffer.from(stored().buffer).equals(CHECKED_WAV)).toBe(true);
  });

  it('refuses samples in another voice, and stores nothing', async () => {
    passedConsent();
    // Matches at the start, another voice after it: the whole sample would be cloned
    checkedSample.mockResolvedValueOnce(checked([READER, { vector: [0, 1, 0], method: 'neural' }]));
    expect(await upload()).toEqual({ status: 403, body: { error: 'speaker_mismatch' } });
    expect(updateAgentVoice).not.toHaveBeenCalled();
    expect(consents.get('consent-1')?.uploadId).toBeUndefined();
  });

  it('answers 503 when no print can be made, or the consent was kept without one', async () => {
    passedConsent();
    checkedSample.mockResolvedValueOnce(null);
    expect(await upload()).toEqual({ status: 503, body: { error: 'speaker_check_unavailable' } });
    passedConsent({ speakerPrint: undefined });
    checkedSample.mockResolvedValueOnce(checked([READER]));
    expect(await upload()).toEqual({ status: 503, body: { error: 'speaker_check_unavailable' } });
    expect(updateAgentVoice).not.toHaveBeenCalled();
  });

  it('makes no print for samples the consent refuses anyway', async () => {
    passedConsent({ status: 'pending', verifiedAt: undefined });
    expect(await upload()).toEqual({ status: 403, body: { error: 'not_verified' } });
    expect(checkedSample).not.toHaveBeenCalled();
  });

  it('makes no print and checks no speaker with the flag off', async () => {
    vi.stubEnv('TWIN_CONSENT_SPEAKER_MATCH', 'off');
    passedConsent({ speakerPrint: undefined });
    expect((await upload()).status).toBe(200);
    expect(checkedSample).not.toHaveBeenCalled();
    expect(stored().mimeType).toBe('audio/webm'); // unchanged with the check off
    expect(Buffer.from(stored().buffer).equals(Buffer.from(SAMPLE, 'base64'))).toBe(true);
  });

  it('refuses audio that is not a base64 string with a 400, before any check', async () => {
    passedConsent();
    const call = post({ audio: 12345, mimeType: 'audio/webm', consentId: 'consent-1' });
    await handleVoiceUpload(call.req, call.res, 'u1', 'agent-1');
    expect(call.result()).toEqual({ status: 400, body: { error: 'Audio data is required' } });
    expect(checkedSample).not.toHaveBeenCalled();
  });
});
