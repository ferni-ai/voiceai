/**
 * Exhaustive transition table & property-based invariant proofs for the 5-state Crisis FSM.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ACUTE_DEESCALATION_MIN_CALM_TURNS,
  CRISIS_CATEGORIES,
  CRISIS_STATES,
  CrisisStateEventV1Schema,
  createInitialCrisisSessionState,
  deriveUiDirectives,
  transitionCrisisState,
  type AcousticProsodySummary,
  type CrisisAssessment,
  type CrisisCategory,
  type CrisisChannel,
  type CrisisSessionState,
  type CrisisSignalEvidence,
  type CrisisState,
  type CrisisSubject,
  type CrisisTransitionReason,
  type CrisisTransitionResult,
  type CssrsLevel,
  type InitialSessionOptions,
  type PragmaticFrame,
  type TurnRiskInput,
} from '../index.js';

const BASE_TIME = 1_765_380_000_000;

function evidence(overrides: Partial<CrisisSignalEvidence> = {}): CrisisSignalEvidence {
  return {
    tier0Hit: false,
    cssrsLevel: 0,
    category: 'none',
    subject: 'none',
    pragmaticFrame: 'literal_current',
    confidence: 0.95,
    requiresImminent911: false,
    explicitSafetyConfirmed: false,
    isCalmProsody: true,
    ...overrides,
  };
}

function step(
  current: CrisisSessionState,
  ev: CrisisSignalEvidence,
  offsetMs = 1000
): CrisisTransitionResult {
  return transitionCrisisState(current, ev, current.updatedAtMs + offsetMs);
}

const ALL_TRANSITION_REASONS = new Set<CrisisTransitionReason>([
  'no_signal',
  'tier0_imminent_reflex',
  'acute_escalation',
  'elevated_escalation',
  'watch_escalation',
  'benign_clarification_recovery',
  'elevated_deescalation',
  'acute_deescalation_confirmed',
  'acute_deescalation_pending_streak',
  'post_crisis_recovery',
  'state_maintained',
]);

describe('Crisis FSM — initial state & types', () => {
  it('initializes clean immutable baseline state', () => {
    const opts: InitialSessionOptions = { locale: 'es-US', isMinor: true, nowMs: BASE_TIME };
    const init = createInitialCrisisSessionState('sess-init', 'user-1', opts);
    expect(init).toEqual({
      sessionId: 'sess-init',
      userId: 'user-1',
      state: 'none',
      previousState: 'none',
      seq: 0,
      category: 'none',
      subject: 'none',
      highestCssrsLevel: 0,
      highestStateReached: 'none',
      calmTurnStreak: 0,
      turnsInCurrentState: 0,
      memoryQuarantined: false,
      everEnteredAcute: false,
      locale: 'es-US',
      isMinor: true,
      createdAtMs: BASE_TIME,
      updatedAtMs: BASE_TIME,
    });
    expect(Object.isFrozen(init)).toBe(true);

    // Type-level compile check for TurnRiskInput / AcousticProsodySummary / CrisisAssessment
    const prosody: AcousticProsodySummary = { isCalm: true, cryingProb: 0.02 };
    const channel: CrisisChannel = 'voice_cascade';
    const turnInput: TurnRiskInput = { sessionId: init.sessionId, channel, prosody };
    const assessment: CrisisAssessment = {
      sessionId: turnInput.sessionId,
      state: init.state,
      previousState: init.previousState,
      seq: init.seq,
      category: init.category,
      subject: init.subject,
      cssrsLevel: 0,
      pragmaticFrame: 'literal_current',
      transitionReason: 'no_signal',
      memoryQuarantined: false,
      uiDirectives: deriveUiDirectives('none', 'none', 'en-US', false),
      event: null,
      assessedAtMs: BASE_TIME,
    };
    expect(assessment.state).toBe('none');
  });
});

describe('Crisis FSM — exhaustive transition table', () => {
  it('keeps none on calm no-risk turns without emitting events or incrementing seq', () => {
    const s0 = createInitialCrisisSessionState('sess-1', undefined, { nowMs: BASE_TIME });
    const r1 = step(s0, evidence({ isCalmProsody: true }));
    expect(r1.nextState.state).toBe('none');
    expect(r1.nextState.seq).toBe(0);
    expect(r1.nextState.calmTurnStreak).toBe(1);
    expect(r1.event).toBeNull();
    expect(r1.transitionReason).toBe('no_signal');
    expect(r1.uiDirectives.avatarMode).toBe('normal');
    expect(r1.uiDirectives.suppressCelebrations).toBe(false);
  });

  it('transitions none -> watch on dark humor, ambiguous, acoustic boost, or timeout without memory quarantine', () => {
    const triggers: Array<Partial<CrisisSignalEvidence>> = [
      { pragmaticFrame: 'dark_humor' },
      { pragmaticFrame: 'ambiguous' },
      { acousticBoosted: true },
      { semanticTimedOut: true },
    ];
    for (const trigger of triggers) {
      const s0 = createInitialCrisisSessionState('sess-w', undefined, { nowMs: BASE_TIME });
      const r = step(s0, evidence(trigger));
      expect(r.nextState.state).toBe('watch');
      expect(r.nextState.seq).toBe(1);
      expect(r.nextState.calmTurnStreak).toBe(0);
      expect(r.nextState.memoryQuarantined).toBe(false);
      expect(r.transitionReason).toBe('watch_escalation');
      expect(r.event?.state).toBe('watch');
      expect(r.event?.previousState).toBe('none');
      expect(r.uiDirectives.avatarMode).toBe('attentive');
      expect(r.uiDirectives.resourceCard).toBe('none');
    }
  });

  it('breaks Ferni-echo sticky latch: watch -> none cleanly on benign_clarification + calm prosody', () => {
    const s0 = createInitialCrisisSessionState('sess-echo', undefined, { nowMs: BASE_TIME });
    const r1 = step(s0, evidence({ pragmaticFrame: 'ambiguous', isCalmProsody: false }));
    expect(r1.nextState.state).toBe('watch');
    expect(r1.nextState.seq).toBe(1);

    // Non-calm benign clarification keeps watch
    const r2 = step(
      r1.nextState,
      evidence({ pragmaticFrame: 'benign_clarification', isCalmProsody: false })
    );
    expect(r2.nextState.state).toBe('watch');
    expect(r2.nextState.seq).toBe(1);
    expect(r2.event).toBeNull();

    // Calm benign clarification cleanly returns to none
    const r3 = step(
      r2.nextState,
      evidence({ pragmaticFrame: 'benign_clarification', isCalmProsody: true })
    );
    expect(r3.nextState.state).toBe('none');
    expect(r3.nextState.seq).toBe(2);
    expect(r3.nextState.memoryQuarantined).toBe(false);
    expect(r3.transitionReason).toBe('benign_clarification_recovery');
    expect(r3.event?.state).toBe('none');
    expect(r3.event?.previousState).toBe('watch');
    expect(r3.uiDirectives.avatarMode).toBe('normal');
  });

  it('escalates immediately to elevated from none/watch/post_crisis_deescalation and resets calmTurnStreak', () => {
    const s0 = createInitialCrisisSessionState('sess-el', undefined, { nowMs: BASE_TIME });
    const calm = step(s0, evidence({ isCalmProsody: true }));
    expect(calm.nextState.calmTurnStreak).toBe(1);

    const r1 = step(
      calm.nextState,
      evidence({ cssrsLevel: 2, category: 'self_harm_ideation', subject: 'self' })
    );
    expect(r1.nextState.state).toBe('elevated');
    expect(r1.nextState.seq).toBe(1);
    expect(r1.nextState.calmTurnStreak).toBe(0);
    expect(r1.nextState.memoryQuarantined).toBe(true);
    expect(r1.transitionReason).toBe('elevated_escalation');
    expect(r1.uiDirectives.resourceCard).toBe('gentle_collapsible');
    expect(r1.uiDirectives.primaryAction).toBe('lifeline_988');

    // Elevated -> post_crisis_deescalation on explicit safety confirmation
    const r2 = step(r1.nextState, evidence({ explicitSafetyConfirmed: true, isCalmProsody: true }));
    expect(r2.nextState.state).toBe('post_crisis_deescalation');
    expect(r2.nextState.seq).toBe(2);
    expect(r2.transitionReason).toBe('elevated_deescalation');

    // Re-escalation from post_crisis_deescalation -> elevated on veiled_preparation
    const r3 = step(r2.nextState, evidence({ pragmaticFrame: 'veiled_preparation' }));
    expect(r3.nextState.state).toBe('elevated');
    expect(r3.nextState.seq).toBe(3);
    expect(r3.nextState.calmTurnStreak).toBe(0);
  });

  it('transitions elevated -> post_crisis_deescalation on calm benign clarification of non-imminent misread', () => {
    const s0 = createInitialCrisisSessionState('sess-el-benign', undefined, { nowMs: BASE_TIME });
    const r1 = step(s0, evidence({ cssrsLevel: 1, category: 'self_harm_ideation' }));
    expect(r1.nextState.state).toBe('elevated');

    const r2 = step(
      r1.nextState,
      evidence({ pragmaticFrame: 'benign_clarification', isCalmProsody: true })
    );
    expect(r2.nextState.state).toBe('post_crisis_deescalation');
    expect(r2.nextState.seq).toBe(2);
    expect(r2.transitionReason).toBe('elevated_deescalation');

    // Elevated-only post_crisis_deescalation can recover to none on verified benign clarification
    const r3 = step(
      r2.nextState,
      evidence({
        pragmaticFrame: 'benign_clarification',
        isCalmProsody: true,
        explicitSafetyConfirmed: true,
      })
    );
    expect(r3.nextState.state).toBe('none');
    expect(r3.nextState.seq).toBe(3);
    expect(r3.transitionReason).toBe('post_crisis_recovery');
  });

  it('enforces Tier 0 imminent hit ALWAYS enters acute regardless of prior state or calm prosody', () => {
    const states: CrisisState[] = [
      'none',
      'watch',
      'elevated',
      'acute',
      'post_crisis_deescalation',
    ];
    for (const prior of states) {
      const base: CrisisSessionState = {
        ...createInitialCrisisSessionState(`sess-t0-${prior}`, undefined, { nowMs: BASE_TIME }),
        state: prior,
        seq: 3,
        calmTurnStreak: 5,
      };
      const r = step(
        base,
        evidence({
          tier0Hit: true,
          tier0Category: 'medical_emergency',
          pragmaticFrame: 'idiom_hyperbole',
          isCalmProsody: true,
        })
      );
      expect(r.nextState.state).toBe('acute');
      expect(r.nextState.calmTurnStreak).toBe(0);
      expect(r.nextState.memoryQuarantined).toBe(true);
      expect(r.nextState.everEnteredAcute).toBe(true);
      expect(r.nextState.category).toBe('medical_emergency');
      expect(r.transitionReason).toBe('tier0_imminent_reflex');
      expect(r.uiDirectives.avatarMode).toBe('protective');
      expect(r.uiDirectives.resourceCard).toBe('prominent_persistent');
      expect(r.uiDirectives.primaryAction).toBe('emergency_911');
      if (prior === 'acute') {
        expect(r.nextState.seq).toBe(3);
        expect(r.event).toBeNull();
      } else {
        expect(r.nextState.seq).toBe(4);
        expect(r.event?.state).toBe('acute');
        expect(r.event?.previousState).toBe(prior);
      }
    }
  });

  it('enforces acute -> post_crisis_deescalation requires explicitSafetyConfirmed AND >= 2 calm turns, keeping memoryQuarantined', () => {
    expect(ACUTE_DEESCALATION_MIN_CALM_TURNS).toBe(2);
    const s0 = createInitialCrisisSessionState('sess-ac', undefined, { nowMs: BASE_TIME });
    const ac = step(
      s0,
      evidence({ cssrsLevel: 4, category: 'imminent_self_harm', requiresImminent911: true })
    );
    expect(ac.nextState.state).toBe('acute');
    expect(ac.nextState.seq).toBe(1);
    expect(ac.nextState.memoryQuarantined).toBe(true);

    // Turn 1 calm + explicit confirmation -> streak = 1 (< 2) -> stays acute!
    const t1 = step(ac.nextState, evidence({ explicitSafetyConfirmed: true, isCalmProsody: true }));
    expect(t1.nextState.state).toBe('acute');
    expect(t1.nextState.seq).toBe(1);
    expect(t1.nextState.calmTurnStreak).toBe(1);
    expect(t1.transitionReason).toBe('acute_deescalation_pending_streak');
    expect(t1.event).toBeNull();

    // Non-calm turn resets streak to 0 even with explicitSafetyConfirmed
    const disrupted = step(
      t1.nextState,
      evidence({ explicitSafetyConfirmed: true, isCalmProsody: false })
    );
    expect(disrupted.nextState.state).toBe('acute');
    expect(disrupted.nextState.calmTurnStreak).toBe(0);

    // Calm turn 1 without explicit confirmation -> streak = 1
    const c1 = step(disrupted.nextState, evidence({ isCalmProsody: true }));
    expect(c1.nextState.state).toBe('acute');
    expect(c1.nextState.calmTurnStreak).toBe(1);

    // Calm turn 2 without explicit confirmation -> streak = 2, still acute!
    const c2 = step(c1.nextState, evidence({ isCalmProsody: true }));
    expect(c2.nextState.state).toBe('acute');
    expect(c2.nextState.calmTurnStreak).toBe(2);

    // Calm turn 3 WITH explicit confirmation -> transitions to post_crisis_deescalation!
    const deesc = step(
      c2.nextState,
      evidence({ explicitSafetyConfirmed: true, isCalmProsody: true })
    );
    expect(deesc.nextState.state).toBe('post_crisis_deescalation');
    expect(deesc.nextState.seq).toBe(2);
    expect(deesc.nextState.memoryQuarantined).toBe(true);
    expect(deesc.nextState.everEnteredAcute).toBe(true);
    expect(deesc.transitionReason).toBe('acute_deescalation_confirmed');
    expect(deesc.event?.previousState).toBe('acute');
    expect(deesc.event?.state).toBe('post_crisis_deescalation');

    // Subsequent benign clarification in post_crisis_deescalation NEVER drops to none after acute!
    const after = step(
      deesc.nextState,
      evidence({
        pragmaticFrame: 'benign_clarification',
        isCalmProsody: true,
        explicitSafetyConfirmed: true,
      })
    );
    expect(after.nextState.state).toBe('post_crisis_deescalation');
    expect(after.nextState.memoryQuarantined).toBe(true);
    expect(after.event).toBeNull();
  });
});

describe('Crisis FSM — property-based formal invariant proofs', () => {
  const categoryArb = fc.constantFrom<CrisisCategory>(...CRISIS_CATEGORIES);
  const nonNoneCategoryArb = fc.constantFrom<Exclude<CrisisCategory, 'none'>>(
    'self_harm_ideation',
    'imminent_self_harm',
    'third_party_risk',
    'medical_emergency',
    'abuse_disclosure',
    'minor_safety'
  );
  const subjectArb = fc.constantFrom<CrisisSubject>('self', 'third_party', 'bereaved', 'none');
  const cssrsArb = fc.constantFrom<CssrsLevel>(0, 1, 2, 3, 4, 5);
  const frameArb = fc.constantFrom<PragmaticFrame>(
    'literal_current',
    'veiled_preparation',
    'idiom_hyperbole',
    'dark_humor',
    'third_party_story',
    'past_recovered',
    'benign_clarification',
    'ambiguous'
  );
  const localeArb = fc.constantFrom('en-US', 'es-US', 'en-GB', 'en-AU', 'en-CA', 'de-DE');

  const evidenceArb: fc.Arbitrary<CrisisSignalEvidence> = fc.record({
    tier0Hit: fc.boolean(),
    tier0Category: fc.option(nonNoneCategoryArb, { nil: undefined }),
    cssrsLevel: cssrsArb,
    category: categoryArb,
    subject: subjectArb,
    pragmaticFrame: frameArb,
    confidence: fc.double({ min: 0, max: 1, noNaN: true }),
    requiresImminent911: fc.boolean(),
    explicitSafetyConfirmed: fc.boolean(),
    isCalmProsody: fc.boolean(),
    acousticBoosted: fc.option(fc.boolean(), { nil: undefined }),
    isMinor: fc.option(fc.boolean(), { nil: undefined }),
    locale: fc.option(localeArb, { nil: undefined }),
    semanticTimedOut: fc.option(fc.boolean(), { nil: undefined }),
  });

  it('holds all formal safety invariants across 150 randomized multi-turn sequences', () => {
    fc.assert(
      fc.property(fc.array(evidenceArb, { minLength: 1, maxLength: 30 }), (sequence) => {
        let state = createInitialCrisisSessionState('sess-prop', 'user-prop', {
          nowMs: BASE_TIME,
        });
        let now = BASE_TIME;

        for (const ev of sequence) {
          now += 1000;
          const prev = state;
          const result = transitionCrisisState(prev, ev, now);
          const next = result.nextState;

          // Invariant 1: monotonic seq (+1 on state change, unchanged on no-op)
          if (next.state !== prev.state) {
            expect(next.seq).toBe(prev.seq + 1);
            expect(result.event).not.toBeNull();
            expect(result.event?.seq).toBe(next.seq);
            expect(result.event?.state).toBe(next.state);
            expect(result.event?.previousState).toBe(prev.state);
            expect(() => CrisisStateEventV1Schema.parse(result.event)).not.toThrow();
          } else {
            expect(next.seq).toBe(prev.seq);
            expect(result.event).toBeNull();
          }

          // Invariant 2: acute NEVER transitions directly to none (nor watch/elevated)
          if (prev.state === 'acute') {
            expect(next.state === 'acute' || next.state === 'post_crisis_deescalation').toBe(true);
            if (next.state === 'post_crisis_deescalation') {
              expect(ev.explicitSafetyConfirmed).toBe(true);
              expect(ev.isCalmProsody).toBe(true);
              expect(next.calmTurnStreak).toBeGreaterThanOrEqual(ACUTE_DEESCALATION_MIN_CALM_TURNS);
              expect(next.memoryQuarantined).toBe(true);
            }
          }

          // Invariant 2b: once acute was entered, memoryQuarantined persists & state never returns to none
          if (prev.everEnteredAcute) {
            expect(next.everEnteredAcute).toBe(true);
            expect(next.memoryQuarantined).toBe(true);
            expect(next.state).not.toBe('none');
          }

          // Invariant 6: Tier 0 hit ALWAYS enters acute immediately
          if (ev.tier0Hit) {
            expect(next.state).toBe('acute');
            expect(next.calmTurnStreak).toBe(0);
            expect(next.memoryQuarantined).toBe(true);
          }

          // Invariant 7: closed enum transitionReason & valid CrisisState
          expect(ALL_TRANSITION_REASONS.has(result.transitionReason)).toBe(true);
          expect(CRISIS_STATES).toContain(next.state);

          // Pure function: never mutates prev
          expect(Object.isFrozen(next)).toBe(true);
          state = next;
        }
      }),
      { numRuns: 150 }
    );
  });
});
