/**
 * Starting and checking a spoken voice-clone consent (TWIN_VOICE_CONSENT).
 * Names are fictional.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  startVoiceConsent,
  verifyVoiceConsent,
  type VoiceConsentDeps,
} from '../voice-consent-session.js';
import { claimOutcome, type VoiceConsentRecord } from '../../domain/voice-consent-record.js';
import type { SpeakerPrint } from '../../domain/consent-speaker.js';
import type { VoiceConsentStore } from '../../ports/voice-consent-store.js';

/** The rule under test: a consent lasts 15 minutes and allows 5 tries. */
const CONSENT_TTL_MS = 15 * 60 * 1000;
const MAX_CONSENT_ATTEMPTS = 5;
const READING = { audio: Buffer.from('a'), mimeType: 'audio/webm' };
const NOW = Date.UTC(2026, 11, 12, 15, 0); // 10:00 in New York, Dec 12

function memoryStore(): VoiceConsentStore & { docs: Map<string, VoiceConsentRecord> } {
  const docs = new Map<string, VoiceConsentRecord>();
  return {
    docs,
    create: vi.fn(async (uid: string, id: string, record: VoiceConsentRecord) => {
      docs.set(`${uid}/${id}`, record);
    }),
    claimAttempt: vi.fn(async (uid, id, agentId, now, max) => {
      const outcome = claimOutcome(docs.get(`${uid}/${id}`), agentId, now, max);
      if (outcome.ok) docs.set(`${uid}/${id}`, outcome.record);
      return outcome;
    }),
    markVerified: vi.fn(
      async (
        uid: string,
        id: string,
        verifiedAt: number,
        transcript: string,
        speakerPrint?: SpeakerPrint
      ) => {
        const doc = docs.get(`${uid}/${id}`);
        if (!doc) return;
        docs.set(`${uid}/${id}`, {
          ...doc,
          status: 'verified',
          verifiedAt,
          transcript,
          speakerPrint,
        });
      }
    ),
    sampleRefusal: vi.fn(async () => 'no_consent' as const),
    attachUpload: vi.fn(async () => undefined),
    spendOnClone: vi.fn(async () => 'no_consent' as const),
    releaseClone: vi.fn(async () => undefined),
    forgetReaderPrint: vi.fn(async () => undefined),
    eraseForAgent: vi.fn(async () => 0),
  };
}

function deps(
  overrides: Partial<VoiceConsentDeps> = {}
): VoiceConsentDeps & { store: ReturnType<typeof memoryStore> } {
  const store = memoryStore();
  return {
    accountName: async () => 'Dana Reyes',
    agentExists: async () => true,
    transcribe: vi.fn(async () => ''),
    now: () => NOW,
    newId: () => 'consent-1',
    ...overrides,
    store,
  };
}

describe('startVoiceConsent', () => {
  it('names the account holder for a twin of yourself, whatever name the request sends', async () => {
    const d = deps();
    const result = await startVoiceConsent(d, 'uid-1', 'agent-1', {
      forWhom: 'self',
      subjectName: 'Someone Else',
      timeZone: 'America/New_York',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toMatch(
      /^My name is Dana Reyes\. I agree that Ferni may make an AI copy of my voice for my own use\. .*Today is December 12, 2026\./
    );
    expect(result.text).not.toContain('Someone Else');
    expect(result.expiresAt).toBe(NOW + CONSENT_TTL_MS);
    const stored = d.store.docs.get('uid-1/consent-1');
    expect(stored).toMatchObject({
      agentId: 'agent-1',
      forWhom: 'self',
      status: 'pending',
      creatorUid: 'uid-1',
      attempts: 0,
    });
    expect(stored?.statement.creatorName).toBeNull();
  });

  it("names the account holder as who it is for when it is someone else's voice", async () => {
    const d = deps();
    const result = await startVoiceConsent(d, 'uid-1', 'agent-1', {
      forWhom: 'other',
      subjectName: 'Marisol Vega',
    });
    expect(result.ok && result.text).toMatch(
      /^My name is Marisol Vega\. I agree that Ferni may make an AI copy of my voice for Dana Reyes's private use\./
    );
  });

  it('refuses an account with no name, before storing anything', async () => {
    const d = deps({ accountName: async () => null });
    const result = await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'self' });
    expect(result).toEqual({ ok: false, error: 'account_name_needed' });
    expect(d.store.create).not.toHaveBeenCalled();
  });

  it("refuses an agent that isn't the caller's", async () => {
    const d = deps({ agentExists: async () => false });
    expect(await startVoiceConsent(d, 'uid-1', 'agent-9', { forWhom: 'self' })).toEqual({
      ok: false,
      error: 'agent_not_found',
    });
    expect(d.store.create).not.toHaveBeenCalled();
  });

  it('refuses a subject that is a sentence, or missing, as a name to fix', async () => {
    const d = deps();
    for (const subjectName of ['everyone I know', '', undefined]) {
      expect(
        await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'other', subjectName })
      ).toEqual({ ok: false, error: 'name_not_speakable' });
    }
    expect(d.store.create).not.toHaveBeenCalled();
  });

  it("blames the account when the account's own name can't be read", async () => {
    const d = deps({ accountName: async () => 'no one' });
    expect(await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'self' })).toEqual({
      ok: false,
      error: 'account_name_needed',
    });
    expect(
      await startVoiceConsent(d, 'uid-1', 'agent-1', {
        forWhom: 'other',
        subjectName: 'Marisol Vega',
      })
    ).toEqual({ ok: false, error: 'account_name_needed' });
  });
});

describe('the spoken date', () => {
  it("is the reader's date, and today in UTC for an unknown zone", async () => {
    const lateEvening = Date.UTC(2026, 11, 13, 2, 0); // Dec 12, 21:00 in New York
    const d = deps({ now: () => lateEvening });
    const dateIn = async (timeZone: string | undefined): Promise<string | undefined> => {
      const result = await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'self', timeZone });
      return result.ok ? /Today is ([^.]+)\./.exec(result.text)?.[1] : undefined;
    };
    expect(await dateIn('America/New_York')).toBe('December 12, 2026');
    expect(await dateIn('Not/AZone')).toBe('December 13, 2026');
    expect(await dateIn(undefined)).toBe('December 13, 2026');
  });
});

describe('verifyVoiceConsent', () => {
  async function started(overrides: Partial<VoiceConsentDeps> = {}) {
    const d = deps(overrides);
    const result = await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'self' });
    if (!result.ok) throw new Error('start failed');
    return { d, text: result.text };
  }

  it('verifies a word-for-word reading and keeps what was heard', async () => {
    const { d, text } = await started();
    vi.mocked(d.transcribe).mockResolvedValueOnce(text);
    const result = await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(result).toEqual({ ok: true, verified: true, consentId: 'consent-1' });
    expect(d.store.docs.get('uid-1/consent-1')).toMatchObject({
      status: 'verified',
      verifiedAt: NOW,
      transcript: text,
    });
  });

  it('names the part to read again, counts the try and leaves it pending', async () => {
    const { d, text } = await started();
    vi.mocked(d.transcribe).mockResolvedValueOnce(text.replace('I agree', 'she agrees'));
    const result = await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(result).toEqual({
      ok: true,
      verified: false,
      readAgain: 'the agreement',
      attemptsLeft: MAX_CONSENT_ATTEMPTS - 1,
    });
    expect(d.store.markVerified).not.toHaveBeenCalled();
    expect(d.store.docs.get('uid-1/consent-1')?.status).toBe('pending');
  });

  it('refuses once the tries are used up, without transcribing', async () => {
    const { d } = await started();
    for (let i = 0; i < MAX_CONSENT_ATTEMPTS; i++) {
      await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    }
    vi.mocked(d.transcribe).mockClear();
    expect(await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING)).toEqual({
      ok: false,
      error: 'too_many_tries',
    });
    expect(d.transcribe).not.toHaveBeenCalled();
  });

  it('refuses an expired consent and one for another agent, without transcribing', async () => {
    let now = NOW;
    const { d } = await started({ now: () => now });
    expect(await verifyVoiceConsent(d, 'uid-1', 'agent-2', 'consent-1', READING)).toEqual({
      ok: false,
      error: 'not_found',
    });
    now = NOW + CONSENT_TTL_MS;
    expect(await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING)).toEqual({
      ok: false,
      error: 'expired',
    });
    expect(d.transcribe).not.toHaveBeenCalled();
  });

  it('says so when the recording could not be transcribed', async () => {
    const { d } = await started();
    vi.mocked(d.transcribe).mockResolvedValueOnce(null);
    expect(await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING)).toEqual({
      ok: false,
      error: 'transcription_failed',
    });
  });

  it('refuses a second reading once verified', async () => {
    const { d, text } = await started();
    vi.mocked(d.transcribe).mockResolvedValue(text);
    await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING)).toEqual({
      ok: false,
      error: 'already_verified',
    });
  });
});

describe('verifyVoiceConsent with the speaker check (TWIN_CONSENT_SPEAKER_MATCH)', () => {
  const PRINT: SpeakerPrint = { vector: [0.6, 0.8, 0], method: 'neural' };

  async function started(speakerPrint: VoiceConsentDeps['speakerPrint']) {
    const d = deps({ speakerPrint });
    const result = await startVoiceConsent(d, 'uid-1', 'agent-1', { forWhom: 'self' });
    if (!result.ok) throw new Error('start failed');
    return { d, text: result.text };
  }

  it("keeps the reader's print on a passing reading", async () => {
    const print = vi.fn(async () => PRINT);
    const { d, text } = await started(print);
    vi.mocked(d.transcribe).mockResolvedValueOnce(text);
    const result = await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(result).toEqual({ ok: true, verified: true, consentId: 'consent-1' });
    expect(print).toHaveBeenCalledWith(READING.audio, READING.mimeType);
    expect(d.store.docs.get('uid-1/consent-1')?.speakerPrint).toEqual(PRINT);
  });

  it('does not verify when no neural print could be made', async () => {
    for (const made of [null, { vector: [1, 0, 0], method: 'dsp' as const }]) {
      const { d, text } = await started(async () => made);
      vi.mocked(d.transcribe).mockResolvedValueOnce(text);
      expect(await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING)).toEqual({
        ok: false,
        error: 'speaker_check_unavailable',
      });
      expect(d.store.markVerified).not.toHaveBeenCalled();
      expect(d.store.docs.get('uid-1/consent-1')?.status).toBe('pending');
    }
  });

  it('makes no print for a reading that did not match', async () => {
    const print = vi.fn(async () => PRINT);
    const { d, text } = await started(print);
    vi.mocked(d.transcribe).mockResolvedValueOnce(text.replace('I agree', 'she agrees'));
    await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(print).not.toHaveBeenCalled();
  });

  it('keeps no print with the check off', async () => {
    const { d, text } = await started(undefined);
    vi.mocked(d.transcribe).mockResolvedValueOnce(text);
    await verifyVoiceConsent(d, 'uid-1', 'agent-1', 'consent-1', READING);
    expect(d.store.docs.get('uid-1/consent-1')?.speakerPrint).toBeUndefined();
  });
});
