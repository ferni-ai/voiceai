/**
 * Unit & integration tests for PR 5.2 Coaching State Tracker (CST),
 * Receptivity-Gated Active Epistemic Curiosity, and live `assembleContextPacket` hook.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  assembleContextPacket,
  type PacketInput,
} from '../../../agents/personas/context-packet/context-packet.js';
import {
  createInitialCoachingState,
  emitCoachingGuidance,
  evaluateEpistemicCuriosity,
  scoreKnowledgeGapVoI,
  updateCoachingState,
  type CuriosityGapCandidate,
} from '../index.js';

const CST_ON = { COACHING_STATE_TRACKER: 'on' };
const CURIOSITY_ON = { ACTIVE_CURIOSITY: 'on' };
const BOTH_ON = { COACHING_STATE_TRACKER: 'on', ACTIVE_CURIOSITY: 'on' };
const ALL_OFF = {
  COACHING_STATE_TRACKER: 'off',
  ACTIVE_CURIOSITY: 'off',
  ONTOLOGY_CAUSAL_BDI: 'off',
};
const NOW = '2026-12-09T15:00:00.000Z';
const NOW_MS = Date.parse(NOW);

const CANDIDATES: readonly CuriosityGapCandidate[] = [
  {
    targetId: 'ent_biscuit_vet',
    kind: 'stale_or_uncertain_entity',
    topicSlug: 'pet_care',
    salience: 0.65,
    variance: 0.14,
    missingSlotRatio: 0.4,
    ambiguityOrDrift: 0.2,
    lastConfirmedAt: '2026-11-01T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion: 'How did Biscuit do at the vet follow-up, if you feel like sharing?',
  },
  {
    targetId: 'ent_sleep',
    kind: 'open_causal_fork',
    topicSlug: 'sleep',
    salience: 0.92,
    variance: 0.24,
    missingSlotRatio: 0.85,
    ambiguityOrDrift: 0.9,
    lastConfirmedAt: '2026-11-10T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion:
      'Do the rough nights feel more tied to late work or to something else on your mind?',
  },
  {
    targetId: 'goal_dinner',
    kind: 'unverified_bdi_drift',
    topicSlug: 'family_dinners',
    salience: 0.82,
    variance: 0.16,
    missingSlotRatio: 0.5,
    ambiguityOrDrift: 0.75,
    lastConfirmedAt: '2026-11-28T10:00:00.000Z',
    sensitivity: 'ordinary',
    forgottenAt: null,
    gentleQuestion: 'What has been getting in the way of dinners with Mia lately?',
  },
];

const RECEPTIVE_STATE = {
  receptivity: 0.82,
  resistance: 0.1,
  turnsSinceLastQuestion: 5,
  safetySuppressed: false,
};

describe('Coaching State Tracker (CST)', () => {
  it('updates state cleanly on voiceTextMismatch, hedging, resistance, and repeated strategies', () => {
    const s0 = createInitialCoachingState('sess_sam_01');

    const sMismatch = updateCoachingState(
      s0,
      { voiceTextMismatch: { hasMismatch: true, confidence: 0.85, type: 'masked_distress' } },
      CST_ON
    );
    expect(sMismatch.voiceTextMismatch).toBe(0.85);
    expect(emitCoachingGuidance(sMismatch, undefined, CST_ON)?.code).toBe('reflect_back');

    const sHedging = updateCoachingState(
      s0,
      { hedging: { elevated: true, hedgingDensity: 12, confidence: 0.78 }, callerOpenness: 0.7 },
      CST_ON
    );
    expect(sHedging.hedging).toBeGreaterThanOrEqual(0.75);
    expect(emitCoachingGuidance(sHedging, undefined, CST_ON)?.code).toBe('gentle_probe');

    const sResistant = updateCoachingState(
      s0,
      { resistance: { overallDefensiveness: 0.82, readiness: 0.2 }, callerOpenness: 0.2 },
      CST_ON
    );
    expect(sResistant.stage).toBe('stalled');
    expect(emitCoachingGuidance(sResistant, undefined, CST_ON)?.code).toBe('let_them_lead');

    const sStrat1 = updateCoachingState(s0, { offeredStrategyId: 'pomodoro_block' }, CST_ON);
    const sStrat2 = updateCoachingState(sStrat1, { offeredStrategyId: 'pomodoro_block' }, CST_ON);
    expect(sStrat2.repeatedStrategyCount).toBe(1);
    expect(emitCoachingGuidance(sStrat2, undefined, CST_ON)?.code).toBe('change_angle');
  });

  it('fails closed with hold_off and suppresses drift/curiosity during crisis or minor hold', () => {
    const s0 = createInitialCoachingState('sess_sam_02');
    const sCrisis = updateCoachingState(
      s0,
      { safety: { crisisActive: true }, callerOpenness: 0.9 },
      CST_ON
    );
    expect(sCrisis.stage).toBe('holding_space');
    expect(sCrisis.receptivity).toBe(0);
    const hintCrisis = emitCoachingGuidance(sCrisis, { crisisActive: true }, CST_ON)!;
    expect(hintCrisis.code).toBe('hold_off');
    expect(hintCrisis.suppressDriftConfrontation).toBe(true);
    expect(hintCrisis.suppressCuriosity).toBe(true);

    const hintMinor = emitCoachingGuidance(s0, { minorHoldActive: true }, CST_ON)!;
    expect(hintMinor.code).toBe('hold_off');
    expect(hintMinor.suppressDriftConfrontation).toBe(true);
    expect(hintMinor.suppressCuriosity).toBe(true);
  });

  it('is a strict no-op when COACHING_STATE_TRACKER flag is off', () => {
    const s0 = createInitialCoachingState('sess_off');
    expect(updateCoachingState(s0, { resistance: { overallDefensiveness: 0.9 } }, ALL_OFF)).toBe(
      s0
    );
    expect(emitCoachingGuidance(s0, undefined, ALL_OFF)).toBeNull();
  });
});

describe('Receptivity-Gated Active Epistemic Curiosity', () => {
  it('ranks knowledge gaps by VoI and selects top gentle question when caller is receptive', () => {
    const voiFork = scoreKnowledgeGapVoI(CANDIDATES[1]!, NOW_MS);
    const voiStale = scoreKnowledgeGapVoI(CANDIDATES[0]!, NOW_MS);
    expect(voiFork).toBeGreaterThan(voiStale);

    const decision = evaluateEpistemicCuriosity({
      candidates: CANDIDATES,
      coachingState: RECEPTIVE_STATE,
      questionsAskedThisCall: 0,
      nowIso: NOW,
      env: CURIOSITY_ON,
    });

    expect(decision.enabled).toBe(true);
    expect(decision.suppressed).toBe(false);
    expect(decision.selected?.targetId).toBe('ent_sleep');
    expect(decision.ranked[0]!.voiScore).toBeGreaterThanOrEqual(decision.ranked[1]!.voiScore);
  });

  it('strictly suppresses curiosity under low receptivity, resistance, cooldown, budget, crisis, minor hold, or avoidance', () => {
    const base = {
      candidates: CANDIDATES,
      coachingState: RECEPTIVE_STATE,
      questionsAskedThisCall: 0,
      nowIso: NOW,
      env: CURIOSITY_ON,
    };

    expect(
      evaluateEpistemicCuriosity({
        ...base,
        coachingState: { ...RECEPTIVE_STATE, receptivity: 0.35 },
      }).suppressionReason
    ).toBe('low_receptivity');
    expect(
      evaluateEpistemicCuriosity({
        ...base,
        coachingState: { ...RECEPTIVE_STATE, resistance: 0.72 },
      }).suppressionReason
    ).toBe('high_resistance');
    expect(
      evaluateEpistemicCuriosity({
        ...base,
        coachingState: { ...RECEPTIVE_STATE, turnsSinceLastQuestion: 1 },
      }).suppressionReason
    ).toBe('turn_cooldown_active');
    expect(
      evaluateEpistemicCuriosity({ ...base, questionsAskedThisCall: 1 }).suppressionReason
    ).toBe('call_budget_exhausted');
    expect(
      evaluateEpistemicCuriosity({ ...base, safety: { crisisActive: true } }).suppressionReason
    ).toBe('crisis_active');
    expect(
      evaluateEpistemicCuriosity({ ...base, safety: { minorHoldActive: true } }).suppressionReason
    ).toBe('minor_hold_active');
    expect(
      evaluateEpistemicCuriosity({ ...base, safety: { distressLevel: 0.8 } }).suppressionReason
    ).toBe('high_distress');

    const avoidedCandidates = CANDIDATES.map((c) =>
      c.targetId === 'ent_sleep' ? { ...c, callerAvoided: true } : c
    );
    const avoidSleep = evaluateEpistemicCuriosity({ ...base, candidates: avoidedCandidates });
    expect(avoidSleep.selected?.targetId).not.toBe('ent_sleep');
    expect(avoidSleep.filteredCandidateCount).toBe(1);

    expect(evaluateEpistemicCuriosity({ ...base, env: ALL_OFF })).toEqual({
      enabled: false,
      suppressed: true,
      suppressionReason: 'flag_disabled',
      selected: null,
      ranked: [],
      filteredCandidateCount: 0,
    });
  });
});

describe('Live assembleContextPacket integration (flag-off byte-identical & flag-on injection)', () => {
  const basePacketInput: PacketInput = {
    persona: 'Ferni',
    caller: { name: 'Sam Rivera' },
    now: NOW_MS,
    timeZone: 'America/New_York',
    guidance: [
      { id: 'base_warmth', kind: 'style', source: 'persona', text: 'Keep tone warm and grounded.' },
    ],
  };

  it('produces byte-identical assembleContextPacket output when reasoning flags are off', () => {
    const baseline = assembleContextPacket(basePacketInput);
    const curiosityDecision = evaluateEpistemicCuriosity({
      candidates: CANDIDATES,
      coachingState: RECEPTIVE_STATE,
      questionsAskedThisCall: 0,
      nowIso: NOW,
      env: CURIOSITY_ON,
    });
    const withReasoningOff = assembleContextPacket({
      ...basePacketInput,
      reasoning: {
        coachingState: createInitialCoachingState('sess_sam_live'),
        curiosityDecision,
        env: ALL_OFF,
      },
    });
    expect(withReasoningOff.text).toBe(baseline.text);
    expect(withReasoningOff.accounting).toEqual(baseline.accounting);
  });

  it('injects CST + curiosity notes when enabled and suppresses curiosity on crisis hold', () => {
    const state = updateCoachingState(
      createInitialCoachingState('sess_sam_live'),
      { hedging: { elevated: true, confidence: 0.75 }, callerOpenness: 0.7 },
      CST_ON
    );
    const curiosityDecision = evaluateEpistemicCuriosity({
      candidates: CANDIDATES,
      coachingState: RECEPTIVE_STATE,
      questionsAskedThisCall: 0,
      nowIso: NOW,
      env: CURIOSITY_ON,
    });

    const pktOn = assembleContextPacket({
      ...basePacketInput,
      reasoning: { coachingState: state, curiosityDecision, env: BOTH_ON },
    });
    expect(pktOn.text).toContain('tentative');
    expect(pktOn.text).toContain('rough nights');

    const pktCrisis = assembleContextPacket({
      ...basePacketInput,
      reasoning: {
        coachingState: state,
        safety: { crisisActive: true },
        curiosityDecision,
        env: BOTH_ON,
      },
    });
    expect(pktCrisis.text).toContain('Hold off on coaching');
    expect(pktCrisis.text).not.toContain('rough nights');
  });
});
