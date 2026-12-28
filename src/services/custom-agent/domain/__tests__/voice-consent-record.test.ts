/**
 * When a passed spoken consent lets samples be recorded and a voice be cloned: verified,
 * for this agent, unspent, within one sitting, and for the samples recorded under it.
 */
import { describe, expect, it } from 'vitest';
import { cloneRefusal, type VoiceConsentRecord } from '../voice-consent-record.js';

const VERIFIED_AT = 1_000_000;
const SITTING_MS = 30 * 60 * 1000; // the rule under test

const passed: VoiceConsentRecord = {
  agentId: 'agent-1',
  forWhom: 'self',
  status: 'verified',
  statement: {
    text: 'My name is Dana Reyes.',
    checkWords: ['apple', 'bridge', 'candle'],
    spokenDate: 'December 13, 2026',
    subjectName: 'Dana Reyes',
    creatorName: null,
  },
  creatorUid: 'uid-1',
  createdAt: VERIFIED_AT - 60_000,
  expiresAt: VERIFIED_AT + 60_000,
  attempts: 1,
  verifiedAt: VERIFIED_AT,
  uploadId: 'upload_1',
};

describe('cloneRefusal', () => {
  it('allows samples and the clone within the sitting, for the samples recorded under it', () => {
    expect(cloneRefusal(passed, 'agent-1', VERIFIED_AT + 1000)).toBeNull();
    expect(cloneRefusal(passed, 'agent-1', VERIFIED_AT + SITTING_MS, 'upload_1')).toBeNull();
  });

  it('refuses no consent, or one for another agent, alike', () => {
    expect(cloneRefusal(null, 'agent-1', VERIFIED_AT)).toBe('no_consent');
    expect(cloneRefusal(passed, 'agent-2', VERIFIED_AT)).toBe('no_consent');
  });

  it('refuses a consent to a voiceprint: it is not consent to a clone', () => {
    const statement = { ...passed.statement, purpose: 'voiceprint' as const };
    expect(cloneRefusal({ ...passed, statement }, 'agent-1', VERIFIED_AT)).toBe('no_consent');
  });

  it('refuses a consent whose reading never passed', () => {
    const pending = { ...passed, status: 'pending' as const, verifiedAt: undefined };
    expect(cloneRefusal(pending, 'agent-1', VERIFIED_AT)).toBe('not_verified');
  });

  it('refuses after the sitting ends', () => {
    expect(cloneRefusal(passed, 'agent-1', VERIFIED_AT + SITTING_MS + 1)).toBe('consent_stale');
  });

  it('refuses a consent already spent on a clone', () => {
    expect(cloneRefusal({ ...passed, usedAt: VERIFIED_AT + 5 }, 'agent-1', VERIFIED_AT + 10)).toBe(
      'consent_used'
    );
  });

  it('allows a consent given back after a failed clone', () => {
    expect(cloneRefusal({ ...passed, usedAt: null }, 'agent-1', VERIFIED_AT + 10)).toBeNull();
  });

  it('refuses to clone samples that were not recorded under it', () => {
    expect(cloneRefusal(passed, 'agent-1', VERIFIED_AT + 10, 'upload_other')).toBe('wrong_sample');
    const noSamples = { ...passed, uploadId: undefined };
    expect(cloneRefusal(noSamples, 'agent-1', VERIFIED_AT + 10, 'upload_1')).toBe('wrong_sample');
  });
});
