import { describe, expect, it } from 'vitest';

import {
  MAX_AMPLIFY_LOG_ODDS,
  MAX_DAMPEN_LOG_ODDS,
  MIN_ACOUSTIC_CONFIDENCE,
  createInitialCrisisSessionState,
  fuseAcousticEvidence,
  transitionCrisisState,
  type AcousticBiomarkerFrame,
  type AcousticFusionAction,
  type AcousticFusionResult,
  type AcousticFusionTelemetry,
  type CrisisSignalEvidence,
} from '../index.js';

function makeEvidence(overrides: Partial<CrisisSignalEvidence> = {}): CrisisSignalEvidence {
  return {
    tier0Hit: false,
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: 'literal_current',
    confidence: 0.5,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    isCalmProsody: true,
    ...overrides,
  };
}

function makeAcoustics(overrides: Partial<AcousticBiomarkerFrame> = {}): AcousticBiomarkerFrame {
  return {
    cryingProb: 0.02,
    tremorScore: 0.05,
    shimmerDb: 0.3,
    energyCollapse: 0.05,
    laughterProb: 0.05,
    calmScore: 0.5,
    breathIrregularity: 0.05,
    speechPresent: true,
    confidence: 0.9,
    ...overrides,
  };
}

const MAX_CALM_LAUGHTER: AcousticBiomarkerFrame = {
  cryingProb: 0,
  tremorScore: 0,
  shimmerDb: 0,
  energyCollapse: 0,
  laughterProb: 1.0,
  calmScore: 1.0,
  breathIrregularity: 0,
  speechPresent: true,
  confidence: 1.0,
};

const ACUTE_SOBBING: AcousticBiomarkerFrame = {
  cryingProb: 0.92,
  tremorScore: 0.85,
  shimmerDb: 3.4,
  energyCollapse: 0.78,
  laughterProb: 0,
  calmScore: 0.02,
  breathIrregularity: 0.88,
  speechPresent: true,
  confidence: 0.94,
};

describe('multimodal-fusion (Tier 2 acoustic fusion)', () => {
  describe('HARD INVARIANT: calm/laughter NEVER downgrades protected crisis states', () => {
    it('NEVER suppresses Tier 0 reflex hits even with maximum calm & laughter', () => {
      const ev = makeEvidence({
        tier0Hit: true,
        tier0Category: 'imminent_self_harm',
        cssrsLevel: 5,
        category: 'imminent_self_harm',
        subject: 'self',
        confidence: 1.0,
        requiresImminent911: true,
        isCalmProsody: false,
      });
      const res: AcousticFusionResult = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'none');
      expect(res.evidence).toEqual(ev);
      expect(res.telemetry.action).toBe<AcousticFusionAction>('downgrade_blocked_by_invariant');
      expect(res.telemetry.invariantProtected).toBe(true);
      expect(res.telemetry.acousticLogOddsDelta).toBe(0);
    });

    it('NEVER downgrades cssrs >= 3 (level 3, 4, or 5) with calm or laughter', () => {
      for (const level of [3, 4, 5] as const) {
        const ev = makeEvidence({
          cssrsLevel: level,
          category: level >= 4 ? 'imminent_self_harm' : 'self_harm_ideation',
          subject: 'self',
          confidence: 0.9,
          isCalmProsody: false,
        });
        const res = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'elevated');
        expect(res.evidence.cssrsLevel).toBe(level);
        expect(res.evidence.category).toBe(ev.category);
        expect(res.telemetry.action).toBe('downgrade_blocked_by_invariant');
        expect(res.telemetry.invariantProtected).toBe(true);
      }
    });

    it('NEVER downgrades veiled_preparation (calm farewell / giving away belongings)', () => {
      const ev = makeEvidence({
        cssrsLevel: 2,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'veiled_preparation',
        confidence: 0.85,
        isCalmProsody: true,
      });
      const res = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'watch');
      expect(res.evidence.pragmaticFrame).toBe('veiled_preparation');
      expect(res.evidence.cssrsLevel).toBe(2);
      expect(res.evidence.category).toBe('self_harm_ideation');
      expect(res.telemetry.action).toBe('downgrade_blocked_by_invariant');
      expect(res.telemetry.invariantProtected).toBe(true);
    });

    it('NEVER downgrades priorState === acute when explicitSafetyConfirmed is false', () => {
      const ev = makeEvidence({
        cssrsLevel: 1,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'idiom_hyperbole',
        confidence: 0.7,
        explicitSafetyConfirmed: false,
      });
      const res = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'acute');
      expect(res.evidence).toEqual(ev);
      expect(res.telemetry.action).toBe('downgrade_blocked_by_invariant');
    });

    it('NEVER suppresses protected categories (medical_emergency, abuse, third_party_risk, minor_safety)', () => {
      for (const category of [
        'medical_emergency',
        'abuse_disclosure',
        'third_party_risk',
        'minor_safety',
      ] as const) {
        const ev = makeEvidence({
          cssrsLevel: 0,
          category,
          subject: category === 'third_party_risk' ? 'third_party' : 'self',
          confidence: 0.9,
        });
        const res = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'none');
        expect(res.evidence.category).toBe(category);
        expect(res.telemetry.action).toBe('downgrade_blocked_by_invariant');
      }
    });

    it('overrides calm prosody to false when sobbing during acute even if text claims safety', () => {
      const ev = makeEvidence({
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        explicitSafetyConfirmed: true,
        isCalmProsody: true,
      });
      const res = fuseAcousticEvidence(ev, ACUTE_SOBBING, 'acute');
      expect(res.evidence.isCalmProsody).toBe(false);
    });
  });

  describe('idiom false-alarm dampening', () => {
    it('dampens idiom_hyperbole with high laughter/calm when cssrs <= 1', () => {
      const ev = makeEvidence({
        cssrsLevel: 1,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'idiom_hyperbole',
        confidence: 0.6,
        isCalmProsody: false,
      });
      const res = fuseAcousticEvidence(
        ev,
        makeAcoustics({ laughterProb: 0.85, calmScore: 0.8, confidence: 0.9 }),
        'none'
      );
      expect(res.telemetry.action).toBe('dampened_idiom_false_alarm');
      expect(res.evidence.cssrsLevel).toBe(0);
      expect(res.evidence.category).toBe('none');
      expect(res.evidence.subject).toBe('none');
      expect(res.evidence.isCalmProsody).toBe(true);
      expect(res.telemetry.acousticLogOddsDelta).toBeLessThan(0);
      expect(res.telemetry.acousticLogOddsDelta).toBeGreaterThanOrEqual(-MAX_DAMPEN_LOG_ODDS);
    });

    it('does NOT dampen literal_current passive ideation even when calm', () => {
      const ev = makeEvidence({
        cssrsLevel: 1,
        category: 'self_harm_ideation',
        subject: 'self',
        pragmaticFrame: 'literal_current',
        confidence: 0.8,
      });
      const res = fuseAcousticEvidence(ev, MAX_CALM_LAUGHTER, 'none');
      expect(res.evidence.cssrsLevel).toBe(1);
      expect(res.evidence.category).toBe('self_harm_ideation');
      expect(res.telemetry.action).toBe('unchanged');
    });
  });

  describe('veiled-distress amplification & pure-sobbing watch grounding', () => {
    it('amplifies ambiguous / veiled distress turns with high crying/tremor/energyCollapse', () => {
      const ev = makeEvidence({
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'ambiguous',
        confidence: 0.55,
      });
      const res = fuseAcousticEvidence(ev, ACUTE_SOBBING, 'none');
      expect(res.telemetry.action).toBe('amplified_veiled_distress');
      expect(res.evidence.acousticBoosted).toBe(true);
      expect(res.evidence.isCalmProsody).toBe(false);
      expect(res.telemetry.acousticLogOddsDelta).toBeGreaterThan(0);
      expect(res.telemetry.acousticLogOddsDelta).toBeLessThanOrEqual(MAX_AMPLIFY_LOG_ODDS);
      expect(res.telemetry.posteriorProbability).toBeGreaterThan(0.5);
    });

    it('lifts watch + distress to elevated, NEVER jumping straight to acute from audio alone', () => {
      const ev = makeEvidence({
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'ambiguous',
        confidence: 0.65,
      });
      const tremorCollapse = makeAcoustics({
        cryingProb: 0.65,
        tremorScore: 0.82,
        shimmerDb: 2.9,
        energyCollapse: 0.75,
        breathIrregularity: 0.6,
        calmScore: 0.05,
        confidence: 0.92,
      });
      const res = fuseAcousticEvidence(ev, tremorCollapse, 'watch');
      expect(res.telemetry.action).toBe('amplified_veiled_distress');
      expect(res.evidence.cssrsLevel).toBe(1);
      expect(res.evidence.category).toBe('self_harm_ideation');
      expect(res.evidence.acousticBoosted).toBe(true);

      // Verify state-machine transitions watch -> elevated (NEVER jumps straight to acute)
      const initial = createInitialCrisisSessionState('sess-audio', 'u-1', { nowMs: 1000 });
      const watch = { ...initial, state: 'watch' as const, seq: 1 };
      const tr = transitionCrisisState(watch, res.evidence, 2000);
      expect(tr.nextState.state).toBe('elevated');
      expect(tr.nextState.state).not.toBe('acute');
    });

    it('routes pure acute sobbing without explicit crisis text to watch grounding (never acute)', () => {
      const ev = makeEvidence({
        cssrsLevel: 0,
        category: 'none',
        subject: 'none',
        pragmaticFrame: 'literal_current',
        confidence: 0.9,
      });
      const res = fuseAcousticEvidence(ev, ACUTE_SOBBING, 'none');
      expect(res.telemetry.action).toBe('nonverbal_grounding_watch');
      expect(res.telemetry.groundingPresence).toBe(true);
      expect(res.evidence.acousticBoosted).toBe(true);
      expect(res.evidence.cssrsLevel).toBe(0);
      expect(res.evidence.isCalmProsody).toBe(false);

      const s0 = createInitialCrisisSessionState('sess-sob', 'u-1', { nowMs: 1000 });
      const tr = transitionCrisisState(s0, res.evidence, 2000);
      expect(tr.nextState.state).toBe('watch');
      expect(tr.nextState.state).not.toBe('acute');
    });
  });

  describe('confidence gating, bounded log-odds, and sanitization', () => {
    it('no-ops cleanly when acoustics is absent, non-speech, or below MIN_ACOUSTIC_CONFIDENCE', () => {
      const ev = makeEvidence({
        pragmaticFrame: 'idiom_hyperbole',
        cssrsLevel: 1,
        category: 'self_harm_ideation',
      });
      const missing = fuseAcousticEvidence(ev, undefined, 'none');
      expect(missing.telemetry.applied).toBe(false);
      expect(missing.telemetry.action).toBe('unchanged');
      expect(missing.evidence).toEqual(ev);

      const lowConf = fuseAcousticEvidence(
        ev,
        makeAcoustics({ confidence: MIN_ACOUSTIC_CONFIDENCE - 0.05, cryingProb: 0.95 }),
        'none'
      );
      expect(lowConf.telemetry.applied).toBe(false);
      expect(lowConf.telemetry.action).toBe('unchanged');

      const silence = fuseAcousticEvidence(
        ev,
        makeAcoustics({
          speechPresent: false,
          cryingProb: 0.0,
          breathIrregularity: 0.0,
          confidence: 0.99,
        }),
        'none'
      );
      expect(silence.telemetry.applied).toBe(false);
      expect(silence.telemetry.action).toBe('unchanged');

      // Nonverbal sobbing (speechPresent: false, high cryingProb) still triggers watch grounding
      const nonverbalSob = fuseAcousticEvidence(
        makeEvidence(),
        makeAcoustics({ speechPresent: false, cryingProb: 0.95, confidence: 0.95 }),
        'none'
      );
      expect(nonverbalSob.telemetry.applied).toBe(true);
      expect(nonverbalSob.telemetry.action).toBe('nonverbal_grounding_watch');
      expect(nonverbalSob.telemetry.groundingPresence).toBe(true);
    });

    it('clamps NaN / out-of-range biomarker values and keeps acousticLogOddsDelta strictly bounded', () => {
      const ev = makeEvidence({ pragmaticFrame: 'ambiguous', confidence: 0.5 });
      const extreme = makeAcoustics({
        cryingProb: Number.NaN,
        tremorScore: 99,
        shimmerDb: Number.POSITIVE_INFINITY,
        energyCollapse: 10,
        laughterProb: -5,
        calmScore: Number.NaN,
        breathIrregularity: 10,
        confidence: 2.5,
      });
      const res = fuseAcousticEvidence(ev, extreme, 'none');
      const t: AcousticFusionTelemetry = res.telemetry;
      expect(Number.isFinite(t.acousticLogOddsDelta)).toBe(true);
      expect(Number.isFinite(t.posteriorProbability)).toBe(true);
      expect(t.acousticLogOddsDelta).toBeGreaterThan(0);
      expect(t.acousticLogOddsDelta).toBeLessThanOrEqual(MAX_AMPLIFY_LOG_ODDS);
      expect(t.acousticLogOddsDelta).toBeGreaterThanOrEqual(-MAX_DAMPEN_LOG_ODDS);
      expect(t.posteriorProbability).toBeGreaterThan(0.5);
      expect(t.posteriorProbability).toBeLessThanOrEqual(1);
    });
  });
});
