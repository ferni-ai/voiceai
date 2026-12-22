/**
 * Unit & live L4 wiring tests for Domain 6.4 baseline-calibrated AcousticAffectVector
 * (MULTIMODAL_AFFECT_ATTUNEMENT, #6036).
 */
import { describe, expect, it } from 'vitest';

import { backgroundTurnVoice } from '../../../agents/multi-agent/background-voice-emotion.js';
import type { ProsodyFeatures, VoiceEmotionResult } from '../../../speech/audio-prosody/index.js';
import { computeAcousticAffectVector } from '../index.js';

const D4_FORBIDDEN = /—|\.\.\.|\*[a-z][^*\n]{1,40}\*/i;

describe('computeAcousticAffectVector (L3:affect domain)', () => {
  it('detects tense_activated affect from raised pitch, rushed rate, and stress', () => {
    const vec = computeAcousticAffectVector({
      pitchRelSt: 3.8,
      energyRelDb: 4.5,
      rateRel: 1.35,
      voicedMs: 1800,
      confidence: 0.9,
      stressLevel: 0.78,
    });

    expect(vec.state).toBe('tense_activated');
    expect(vec.tension).toBeGreaterThanOrEqual(0.55);
    expect(vec.arousal).toBeGreaterThan(0.15);
    expect(vec.attunementHint).not.toBeNull();
    expect(vec.attunementHint).not.toMatch(D4_FORBIDDEN);
  });

  it('detects flat_tired / subdued_heavy from dropped energy, slowed rate, and lowered pitch', () => {
    const vec = computeAcousticAffectVector({
      pitchRelSt: -2.8,
      energyRelDb: -6.0,
      rateRel: 0.7,
      pitchSlopeStPerS: -2.5,
      voicedMs: 1600,
      confidence: 0.85,
      vocalValence: -0.4,
    });

    expect(['flat_tired', 'subdued_heavy']).toContain(vec.state);
    expect(vec.fatigue).toBeGreaterThanOrEqual(0.55);
    expect(vec.arousal).toBeLessThan(-0.2);
    expect(vec.attunementHint).not.toBeNull();
    expect(vec.attunementHint).not.toMatch(D4_FORBIDDEN);
  });

  it('detects voice-words mismatch when text valence is upbeat but voice is drained', () => {
    const vec = computeAcousticAffectVector({
      pitchRelSt: -2.5,
      energyRelDb: -5.5,
      rateRel: 0.72,
      voicedMs: 1500,
      confidence: 0.9,
      textValence: 0.6,
    });

    expect(vec.voiceWordsMismatch).toBe(true);
    expect(vec.attunementHint).toMatch(/words sound upbeat/i);
    expect(vec.attunementHint).not.toMatch(D4_FORBIDDEN);
  });

  it('stays steady with null hint on neutral baseline speech or short low-confidence utterances', () => {
    const steady = computeAcousticAffectVector({
      pitchRelSt: 0.2,
      energyRelDb: -0.3,
      rateRel: 1.02,
      voicedMs: 1400,
      confidence: 0.85,
    });
    expect(steady.state).toBe('steady');
    expect(steady.attunementHint).toBeNull();

    const tooShort = computeAcousticAffectVector({
      pitchRelSt: 4.0,
      energyRelDb: 6.0,
      rateRel: 1.4,
      voicedMs: 150,
      confidence: 0.9,
      stressLevel: 0.9,
    });
    expect(tooShort.confidence).toBe(0);
    expect(tooShort.attunementHint).toBeNull();
  });

  it('strictly suppresses attunementHint whenever crisisActive is true', () => {
    const vec = computeAcousticAffectVector({
      pitchRelSt: 4.5,
      energyRelDb: 5.5,
      rateRel: 1.4,
      voicedMs: 1800,
      confidence: 0.95,
      stressLevel: 0.9,
      textValence: 0.5,
      crisisActive: true,
    });
    expect(vec.attunementHint).toBeNull();
  });
});

describe('MULTIMODAL_AFFECT_ATTUNEMENT live wiring in backgroundTurnVoice', () => {
  const sampleProsody: ProsodyFeatures = {
    pitchMean: 235,
    pitchVariance: 45,
    pitchRange: 140,
    pitchContour: 'rising',
    energyMean: -12,
    energyVariance: 12,
    energyPeaks: 5,
    speechRate: 5.8,
    pauseDuration: 180,
    pauseFrequency: 6,
    speakingRatio: 0.9,
    utteranceDuration: 2000,
    jitter: 0.02,
    shimmer: 0.04,
    breathiness: 0.1,
    hnrDb: 18,
  };

  const sampleReading: VoiceEmotionResult = {
    primary: 'anxious',
    confidence: 0.85,
    arousal: 0.82,
    valence: -0.35,
    dominance: 0.4,
    stressLevel: 0.8,
    anxietyMarkers: true,
    sampleCount: 40,
    processingTimeMs: 4,
    prosody: sampleProsody,
  };

  it('omits acousticAffect when MULTIMODAL_AFFECT_ATTUNEMENT is off (default)', () => {
    const res = backgroundTurnVoice(sampleReading, { BACKGROUND_VOICE_EMOTION: 'on' });
    expect(res).toBeDefined();
    expect(res?.acousticAffect).toBeUndefined();
  });

  it('attaches AcousticAffectVector when MULTIMODAL_AFFECT_ATTUNEMENT is on and respects crisisActive', () => {
    const on = backgroundTurnVoice(
      sampleReading,
      { BACKGROUND_VOICE_EMOTION: 'on', MULTIMODAL_AFFECT_ATTUNEMENT: 'on' },
      { sessionId: 'affect-test-session', textValence: 0.5 }
    );
    expect(on?.acousticAffect).toBeDefined();
    expect(on?.acousticAffect?.confidence).toBeGreaterThan(0.4);
    expect(on?.acousticAffect?.attunementHint).not.toBeNull();

    const inCrisis = backgroundTurnVoice(
      sampleReading,
      { BACKGROUND_VOICE_EMOTION: 'on', MULTIMODAL_AFFECT_ATTUNEMENT: 'on' },
      { sessionId: 'affect-test-session', textValence: 0.5, crisisActive: true }
    );
    expect(inCrisis?.acousticAffect?.attunementHint).toBeNull();
  });
});
