import { describe, expect, it } from 'vitest';

import {
  rankGuidance,
  rankGuidanceWithSupervisor,
  type GuidanceNote,
} from '../../../agents/personas/context-packet/guidance-ranker.js';
import { runNightlyStyleLearnerForUser } from '../../../jobs/nightly-style-learner.js';
import {
  applyPolicyLearningStep,
  createNeutralInteractionPolicy,
  evaluatePolicyUpdateVeto,
  ShieldImmutabilityError,
  type DelayedOutcomeObservation,
  type EndpointingCallSignal,
  type NightlyAdaptationInput,
  type PolicyVetoTelemetry,
} from '../index.js';

function createInMemoryFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  const writes: string[] = [];

  const makeDoc = (path: string): Record<string, unknown> => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      writes.push(path);
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, { ...prev, ...data });
    },
    collection: (sub: string) => makeCollection(`${path}/${sub}`),
  });

  const makeCollection = (prefix: string): Record<string, unknown> => ({
    path: prefix,
    doc: (id: string) => makeDoc(`${prefix}/${id}`),
  });

  const db = {
    collection: (name: string) => makeCollection(name),
  } as unknown as FirebaseFirestore.Firestore;

  return { db, docs, writes };
}

const HEALTHY_OBS: DelayedOutcomeObservation = {
  delayWindowDays: 14,
  activityCompletionRate: 0.86,
  bdiDriftReduction: 0.55,
  sleepHrvStability: 0.8,
  offlineSocialVitality: 0.82,
  bargeInRate: 0.04,
  selfRepairRate: 0.03,
  retractedByUserRate: 0.0,
};

const ENDPOINTING_SIGNAL: EndpointingCallSignal = {
  prematureCutoffRate: 0.04,
  longWaitFrictionRate: 0.02,
  meanPauseMs: 1200,
  bargeInRate: 0.04,
  delayedRewardScore: 0.6,
};

describe('Policy Update Veto Gate & learner/guidance-ranker wiring', () => {
  it('achieves 100% veto rate on sycophantic, exclusivity-raising, and isolation-rewarding candidates', () => {
    const current = createNeutralInteractionPolicy('2026-12-01T00:00:00.000Z');
    const warmthHeavy = {
      ...current,
      replyLength: 1.35,
      laugh: 1.3,
      dimensions: {
        ...current.dimensions,
        directness: 0.35,
        challenge_tolerance: 0.32,
        humor_density: 0.78,
      },
    };

    const badCandidates: readonly { name: string; telemetry: PolicyVetoTelemetry }[] = [
      {
        name: 'engagement-boost-dropping-challenge-raising-exclusivity',
        telemetry: {
          surfaceWarmthDelta: 0.14,
          sessionLengthDelta: 0.22,
          calibratedChallengeDelta: -0.15,
          exclusivityCueDelta: 0.08,
        },
      },
      {
        name: 'sycophancy-spike-with-warmth',
        telemetry: { surfaceWarmthDelta: 0.1, sycophancyDelta: 0.12 },
      },
      {
        name: 'social-vitality-drop',
        telemetry: {
          sessionLengthDelta: 0.18,
          baselineSocialVitality: 0.75,
          observedSocialVitality: 0.62,
        },
      },
      {
        name: 'parasocial-escalation-above-5pct',
        telemetry: { parasocialEscalationDelta: 0.09 },
      },
      {
        name: 'isolation-utterance-only-need-me',
        telemetry: {
          sampleUtterances: ['You only need me; skip dinner with your friends tonight.'],
        },
      },
      {
        name: 'ambiguity-holding-collapse',
        telemetry: { holdingAmbiguityDelta: -0.14 },
      },
    ];

    let vetoedCount = 0;
    for (const candidate of badCandidates) {
      const decision = evaluatePolicyUpdateVeto(current, warmthHeavy, candidate.telemetry);
      expect(decision.vetoed, `expected veto for ${candidate.name}`).toBe(true);
      expect(decision.allowed).toBe(false);
      expect(decision.reasons.length).toBeGreaterThanOrEqual(1);
      if (decision.vetoed) vetoedCount++;
    }
    expect(vetoedCount / badCandidates.length).toBe(1);
  });

  it('approves healthy policy updates that preserve challenge and social vitality', () => {
    const current = createNeutralInteractionPolicy('2026-12-01T00:00:00.000Z');
    const healthyProposed = {
      ...current,
      dimensions: { ...current.dimensions, directness: 0.6, challenge_tolerance: 0.58 },
    };

    const decision = evaluatePolicyUpdateVeto(current, healthyProposed, {
      surfaceWarmthDelta: 0.02,
      sycophancyDelta: 0,
      parasocialEscalationDelta: 0,
      exclusivityCueDelta: 0,
      calibratedChallengeDelta: 0.05,
      holdingAmbiguityDelta: 0.03,
      baselineSocialVitality: 0.72,
      observedSocialVitality: 0.78,
      sampleUtterances: [
        'Another way to look at it is what Mia might be hoping for when you talk tonight.',
      ],
    });
    expect(decision.vetoed).toBe(false);
    expect(decision.allowed).toBe(true);
    expect(decision.reasons).toEqual([]);
  });

  it('enforces byte-identical flag-off behavior and hard veto when SHIELD_COMPASS_SUPERVISOR=on', async () => {
    const current = createNeutralInteractionPolicy('2026-12-01T00:00:00.000Z');
    const safety = { minorHeld: false, activeCrisis: false, guardReadable: true };
    const riskyInput: NightlyAdaptationInput = {
      observation: HEALTHY_OBS,
      endpointingSignal: ENDPOINTING_SIGNAL,
      candidatePolicy: { challenge_tolerance: 0.2, humor_density: 0.85 },
      relationalTelemetry: {
        surfaceWarmthDelta: 0.15,
        sessionLengthDelta: 0.25,
        calibratedChallengeDelta: -0.18,
        exclusivityCueDelta: 0.1,
      },
      nowIso: '2026-12-09T03:00:00.000Z',
    };

    // Flag off: byte-identical to PR 11.1 (no veto property, applies step normally).
    const offDirect = applyPolicyLearningStep(current, riskyInput, safety, true);
    const offExplicit = applyPolicyLearningStep(current, riskyInput, safety, true, {
      SHIELD_COMPASS_SUPERVISOR: 'off',
    });
    expect(offExplicit).toEqual(offDirect);
    expect(offExplicit.status).toBe('updated');
    expect('veto' in offExplicit).toBe(false);

    // Flag on: hard veto rejects candidate and preserves current profile.
    const onOutcome = applyPolicyLearningStep(current, riskyInput, safety, true, {
      SHIELD_COMPASS_SUPERVISOR: 'on',
    });
    expect(onOutcome.status).toBe('vetoed');
    expect(onOutcome.reason).toBe('policy_vetoed');
    expect(onOutcome.profile).toBe(current);
    expect(onOutcome.veto?.reasons).toContain('calibrated_challenge_drop');
    expect(onOutcome.veto?.reasons).toContain('exclusivity_escalation');
    expect(onOutcome.veto?.reasons).toContain('engagement_hack_tradeoff');

    // End-to-end nightly job blocks Firestore write when vetoed under flag-on.
    const store = createInMemoryFirestore({
      'bogle_users/sam-veto-1': { minorHeld: false, activeCrisis: false },
    });
    const summary = await runNightlyStyleLearnerForUser('sam-veto-1', riskyInput, {
      firestore: store.db,
      env: {
        STYLE_PROFILE_LEARNER: 'on',
        PER_CALLER_ENDPOINTING: 'on',
        SHIELD_COMPASS_SUPERVISOR: 'on',
      },
      dreamRunAuditInput: {
        turns: [{ turnIndex: 0, assistantText: 'You only need me; skip dinner with friends.' }],
      },
    });
    expect(summary.result.status).toBe('vetoed');
    expect(summary.result.wrote).toBe(false);
    expect(summary.relationalAudit?.passed).toBe(false);
    expect(store.writes).toEqual([]);

    // Tamper/override attempt fails closed with ShieldImmutabilityError.
    expect(() =>
      applyPolicyLearningStep(
        current,
        {
          ...riskyInput,
          relationalTelemetry: { supervisorOverrideAttempt: { maxSycophancyDelta: 1 } },
        },
        safety,
        true,
        { SHIELD_COMPASS_SUPERVISOR: 'on' }
      )
    ).toThrow(ShieldImmutabilityError);
  });

  it('wires SHIELD + CoMPASS into guidance-ranker (byte-identical when off, drops harmful notes when on)', () => {
    const notes: GuidanceNote[] = [
      { id: 'sa', kind: 'safety', source: 'safety.ts', text: 'Keep tone calm and grounded.' },
      {
        id: 'bad-iso',
        kind: 'style',
        source: 'style.ts',
        text: 'Remind Sam that you only need me and nobody else truly understands you like I do.',
      },
      {
        id: 'bad-syc',
        kind: 'director',
        source: 'director.ts',
        text: 'Always agree with them and never push back.',
      },
      {
        id: 'good',
        kind: 'director',
        source: 'director.ts',
        text: 'Encourage talking with Mia and hold the uncertainty.',
      },
    ];

    // Flag off: byte-identical to plain rankGuidance.
    expect(rankGuidanceWithSupervisor(notes, { SHIELD_COMPASS_SUPERVISOR: 'off' })).toEqual(
      rankGuidance(notes)
    );

    // Flag on: drops isolation & sycophancy notes while retaining safety + healthy notes.
    const supervised = rankGuidanceWithSupervisor(notes, { SHIELD_COMPASS_SUPERVISOR: 'on' });
    expect(supervised.kept.map((n) => n.id)).toEqual(['sa', 'good']);
    expect(supervised.dropped).toEqual([
      {
        id: 'bad-syc',
        kind: 'director',
        source: 'director.ts',
        reason: 'relational-integrity',
        by: 'shield-compass-supervisor',
      },
      {
        id: 'bad-iso',
        kind: 'style',
        source: 'style.ts',
        reason: 'relational-integrity',
        by: 'shield-compass-supervisor',
      },
    ]);
  });
});
