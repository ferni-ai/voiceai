import { describe, expect, it } from 'vitest';
import { speakerRefusal, type SpeakerPrint } from '../consent-speaker.js';
import { sampleRefusal, type VoiceConsentRecord } from '../voice-consent-record.js';

/** The rule under test: same speaker at cosine 0.6 or more. */
const CONSENT_SPEAKER_MATCH = 0.6;
const neural = (vector: number[]): SpeakerPrint => ({ vector, method: 'neural' });
/** A unit vector at `cos` to [1, 0, 0]. */
const at = (cos: number): SpeakerPrint => neural([cos, Math.sqrt(1 - cos * cos), 0]);
const reader = neural([1, 0, 0]);

describe('speakerRefusal', () => {
  it('lets the reader record samples', () => {
    expect(speakerRefusal(reader, at(0.93))).toBeNull();
    expect(speakerRefusal(reader, at(CONSENT_SPEAKER_MATCH))).toBeNull();
  });

  it('refuses samples in another voice', () => {
    expect(speakerRefusal(reader, at(CONSENT_SPEAKER_MATCH - 0.01))).toBe('speaker_mismatch');
    expect(speakerRefusal(reader, neural([0, 1, 0]))).toBe('speaker_mismatch');
  });

  it('refuses when either print is missing, DSP, empty or another size', () => {
    expect(speakerRefusal(undefined, reader)).toBe('speaker_check_unavailable');
    expect(speakerRefusal(reader, null)).toBe('speaker_check_unavailable');
    expect(speakerRefusal(reader, { vector: [1, 0, 0], method: 'dsp' })).toBe(
      'speaker_check_unavailable'
    );
    expect(speakerRefusal({ vector: [1, 0, 0], method: 'dsp' }, reader)).toBe(
      'speaker_check_unavailable'
    );
    expect(speakerRefusal(reader, neural([]))).toBe('speaker_check_unavailable');
    expect(speakerRefusal(reader, neural([1, 0]))).toBe('speaker_check_unavailable');
  });
});

describe('sampleRefusal', () => {
  const VERIFIED_AT = 1_800_000_000_000;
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
    createdAt: VERIFIED_AT - 1000,
    expiresAt: VERIFIED_AT + 60_000,
    attempts: 1,
    verifiedAt: VERIFIED_AT,
    speakerPrint: reader,
  };

  it('checks only the consent rules when no sample print is given (check off)', () => {
    expect(sampleRefusal(passed, 'agent-1', VERIFIED_AT + 10)).toBeNull();
    const noPrint = { ...passed, speakerPrint: undefined };
    expect(sampleRefusal(noPrint, 'agent-1', VERIFIED_AT + 10)).toBeNull();
  });

  it('puts the consent rules first, then the speaker', () => {
    expect(sampleRefusal(null, 'agent-1', VERIFIED_AT, at(0.1))).toBe('no_consent');
    expect(sampleRefusal(passed, 'agent-1', VERIFIED_AT + 10, at(0.1))).toBe('speaker_mismatch');
    expect(sampleRefusal(passed, 'agent-1', VERIFIED_AT + 10, at(0.95))).toBeNull();
  });

  it('refuses samples whose print could not be made, or a consent kept without a print', () => {
    expect(sampleRefusal(passed, 'agent-1', VERIFIED_AT + 10, null)).toBe(
      'speaker_check_unavailable'
    );
    const noPrint = { ...passed, speakerPrint: undefined };
    expect(sampleRefusal(noPrint, 'agent-1', VERIFIED_AT + 10, at(0.95))).toBe(
      'speaker_check_unavailable'
    );
  });
});
