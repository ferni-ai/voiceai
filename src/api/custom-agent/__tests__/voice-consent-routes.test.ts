/**
 * The spoken-consent routes: hidden while TWIN_VOICE_CONSENT is off, and each
 * outcome of the use case mapped to its status. Names are fictional.
 */
import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoiceConsentDeps } from '../../../services/custom-agent/index.js';
import {
  claimOutcome,
  type VoiceConsentRecord,
} from '../../../services/custom-agent/domain/voice-consent-record.js';
import { TranscribeBudgetSpentError } from '../../../services/custom-agent/transcribe-budget.js';

const limits = vi.hoisted(() => ({
  refusedByTranscribeLimits: vi.fn(async () => false),
  refusedBySharedPools: vi.fn(async () => false),
}));
vi.mock('../../journal-transcribe-limits.js', () => limits);

const { handleVoiceConsentRoute } = await import('../voice-consent-routes.js');

function post(body: unknown) {
  const req = new EventEmitter() as IncomingMessage;
  req.method = 'POST';
  req.headers = {};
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

function deps(): VoiceConsentDeps {
  const docs = new Map<string, VoiceConsentRecord>();
  return {
    accountName: vi.fn(async () => 'Dana Reyes'),
    agentExists: async () => true,
    store: {
      create: async (_uid, id, record) => void docs.set(id, record),
      claimAttempt: async (_uid, id, agentId, now, max) => {
        const outcome = claimOutcome(docs.get(id), agentId, now, max);
        if (outcome.ok) docs.set(id, outcome.record);
        return outcome;
      },
      markVerified: async () => undefined,
      sampleRefusal: async () => 'no_consent',
      attachUpload: async () => undefined,
      spendOnClone: async () => 'no_consent',
      releaseClone: async () => undefined,
      forgetReaderPrint: async () => undefined,
      eraseForAgent: async () => 0,
    },
    transcribe: vi.fn(async () => 'my name is someone else'),
    now: () => Date.UTC(2026, 11, 12, 15),
    newId: () => 'consent-1',
  };
}

const USER = { userId: 'uid-1', signInProvider: 'password' };
const START = ['agent-1', 'voice', 'consent'];
const VERIFY = ['agent-1', 'voice', 'consent', 'consent-1', 'verify'];

afterEach(() => vi.unstubAllEnvs());

describe('voice consent routes', () => {
  it('leave paths outside voice/consent to the router', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const { req, res } = post({});
    expect(
      await handleVoiceConsentRoute(req, res, USER, ['agent-1', 'voice', 'clone'], deps())
    ).toBe(false);
  });

  it('answer 404 with the flag off, before asking who the account is', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'off');
    const d = deps();
    for (const segments of [START, VERIFY]) {
      const { req, res, result } = post({ forWhom: 'self', audio: 'YQ==' });
      expect(await handleVoiceConsentRoute(req, res, USER, segments, d)).toBe(true);
      expect(result().status).toBe(404);
    }
    expect(d.accountName).not.toHaveBeenCalled();
    expect(d.transcribe).not.toHaveBeenCalled();
  });

  it('leave the body unread with the flag off', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'off');
    for (const segments of [START, VERIFY]) {
      const { req, res } = post({ forWhom: 'self', audio: 'YQ==' });
      const listenedFor: (string | symbol)[] = [];
      req.on('newListener', (event: string | symbol) => listenedFor.push(event));
      await handleVoiceConsentRoute(req, res, USER, segments, deps());
      expect(listenedFor).toEqual([]);
    }
  });

  it('leave other paths and methods under voice/consent to the router', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const { req, res } = post({});
    req.method = 'GET';
    expect(await handleVoiceConsentRoute(req, res, USER, START, deps())).toBe(false);
  });

  it('start a consent and return the statement to read', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const { req, res, result } = post({ forWhom: 'self', timeZone: 'America/New_York' });
    await handleVoiceConsentRoute(req, res, USER, START, deps());
    expect(result().status).toBe(200);
    expect(result().body.consentId).toBe('consent-1');
    expect(result().body.text).toMatch(/^My name is Dana Reyes\./);
  });

  it('answer 400, not 500, to a JSON null body', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    for (const segments of [START, VERIFY]) {
      const { req, res, result } = post(null);
      await handleVoiceConsentRoute(req, res, USER, segments, deps());
      expect(result().status).toBe(400);
    }
  });

  it('refuse a start without forWhom, and a sentence for a name', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const bad = post({ subjectName: 'Marisol Vega' });
    await handleVoiceConsentRoute(bad.req, bad.res, USER, START, deps());
    expect(bad.result().status).toBe(400);
    const sentence = post({ forWhom: 'other', subjectName: 'everyone I know' });
    await handleVoiceConsentRoute(sentence.req, sentence.res, USER, START, deps());
    expect(sentence.result()).toEqual({ status: 400, body: { error: 'name_not_speakable' } });
  });

  it('answer 422 with the part to read again on a reading that does not match', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const d = deps();
    const start = post({ forWhom: 'self' });
    await handleVoiceConsentRoute(start.req, start.res, USER, START, d);
    const reading = post({ audio: 'YQ==', mimeType: 'audio/webm' });
    await handleVoiceConsentRoute(reading.req, reading.res, USER, VERIFY, d);
    expect(reading.result()).toEqual({
      status: 422,
      body: { ok: true, verified: false, readAgain: 'your name', attemptsLeft: 4 },
    });
  });

  it('answer 404 for an unknown consent, 400 without audio, and 503 when the budget is spent', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const d = deps();
    const unknown = post({ audio: 'YQ==' });
    await handleVoiceConsentRoute(unknown.req, unknown.res, USER, VERIFY, d);
    expect(unknown.result()).toEqual({ status: 404, body: { error: 'not_found' } });

    const silent = post({});
    await handleVoiceConsentRoute(silent.req, silent.res, USER, VERIFY, d);
    expect(silent.result().status).toBe(400);

    const start = post({ forWhom: 'self' });
    await handleVoiceConsentRoute(start.req, start.res, USER, START, d);
    vi.mocked(d.transcribe).mockRejectedValueOnce(new TranscribeBudgetSpentError(60));
    const spent = post({ audio: 'YQ==' });
    await handleVoiceConsentRoute(spent.req, spent.res, USER, VERIFY, d);
    expect(spent.result().status).toBe(503);
  });

  it('refuse an anonymous or provider-less caller before any lookup or transcription', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const d = deps();
    const callers = [
      { userId: 'anon-1', signInProvider: 'anonymous', isAnonymous: true },
      { userId: 'api-user', isAnonymous: false }, // an API key or dev mode: no sign-in
    ];
    for (const caller of callers) {
      for (const segments of [START, VERIFY]) {
        const { req, res, result } = post({ forWhom: 'self', audio: 'YQ==' });
        await handleVoiceConsentRoute(req, res, caller, segments, d);
        expect(result()).toEqual({ status: 403, body: { error: 'sign_in_needed' } });
      }
    }
    expect(d.accountName).not.toHaveBeenCalled();
    expect(d.transcribe).not.toHaveBeenCalled();
  });

  it('let a phone-only sign-in start a consent', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    // what requireAuth really gives a phone sign-in: no email, so isAnonymous is true
    const phone = { userId: 'uid-phone', signInProvider: 'phone', isAnonymous: true };
    const { req, res, result } = post({ forWhom: 'self' });
    await handleVoiceConsentRoute(req, res, phone, START, deps());
    expect(result().status).toBe(200);
  });

  it('allow 10 starts an hour per person, then 429', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    const busy = { userId: 'uid-busy', signInProvider: 'password' };
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const { req, res, result } = post({ forWhom: 'self' });
      // eslint-disable-next-line no-await-in-loop -- each start must land before the next counts
      await handleVoiceConsentRoute(req, res, busy, START, deps());
      statuses.push(result().status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('stop at the transcribe limits before reading the body', async () => {
    vi.stubEnv('TWIN_VOICE_CONSENT', 'on');
    limits.refusedByTranscribeLimits.mockResolvedValueOnce(true);
    const d = deps();
    const { req, res } = post({ audio: 'YQ==' });
    await handleVoiceConsentRoute(req, res, USER, VERIFY, d);
    expect(d.transcribe).not.toHaveBeenCalled();
  });
});
