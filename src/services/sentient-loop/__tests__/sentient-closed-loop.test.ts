import { describe, expect, it, vi } from 'vitest';
import {
  computeBrierError,
  type CallerReaction,
  type PredictionOutcome,
} from '../../../memory/ontology/index.js';
import type { CalibratablePrediction } from '../brier-calibration.js';
import {
  buildSentientTurnDirective,
  calibrateUserOutcomePolicy,
} from '../closed-loop-orchestrator.js';

type TurnInput = Parameters<typeof buildSentientTurnDirective>[0];
type CrisisReadDb = NonNullable<TurnInput['db']>;

const ENABLED_ENV = { SENTIENT_CLOSED_LOOP_ENGINE: 'on' } as const;
const NOW = new Date('2026-12-19T12:00:00.000Z');
const NOT_HELD = async () => false;

function makeMockDb(opts: {
  crisisDocs?: Array<Record<string, unknown>>;
  quietUntil?: number;
  throwOnRead?: boolean;
}): CrisisReadDb {
  const collection = (name: string): unknown => {
    if (opts.throwOnRead) throw new Error('Firestore read failed');
    if (name === 'minor_care_holds') {
      const data = opts.quietUntil ? { quietUntil: opts.quietUntil } : undefined;
      return { doc: () => ({ get: async () => ({ data: () => data }) }) };
    }
    const docs = (opts.crisisDocs ?? []).map((d) => ({ data: () => d }));
    const query = {
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ docs }) }) }) }),
    };
    return { doc: () => ({ collection: () => query }) };
  };
  const db: CrisisReadDb = { collection: collection as CrisisReadDb['collection'] };
  return db;
}

function mkResolvedPrediction(
  confidence: number,
  realizedScore: 0 | 1,
  framingHint: string,
  callerReaction: CallerReaction,
  dependencyDrift?: number
): CalibratablePrediction {
  const outcome: PredictionOutcome = {
    resolvedAt: NOW.toISOString(),
    outcome: realizedScore === 1 ? 'confirmed' : 'falsified',
    realizedScore,
    brierError: computeBrierError(confidence, realizedScore),
    evidenceClaimIds: [],
    evidenceSessionId: null,
    callerReaction,
  };
  return { confidence, domain: 'career', intervention: { framingHint }, dependencyDrift, outcome };
}

describe('SENTIENT_CLOSED_LOOP_ENGINE flag & fail-closed safety gate', () => {
  it('returns null with zero DB or hold reads when flag is off', async () => {
    const collectionSpy = vi.fn();
    const holdSpy = vi.fn(NOT_HELD);
    const db: CrisisReadDb = { collection: collectionSpy };
    const base: TurnInput = {
      safetyHold: false,
      userId: 'u-off',
      db,
      backgroundHoldReader: holdSpy,
    };

    expect(await buildSentientTurnDirective({ ...base, env: {} })).toBeNull();
    expect(
      await buildSentientTurnDirective({ ...base, env: { SENTIENT_CLOSED_LOOP_ENGINE: 'off' } })
    ).toBeNull();
    expect(collectionSpy).not.toHaveBeenCalled();
    expect(holdSpy).not.toHaveBeenCalled();
  });

  it('fails closed on crisis_signals, backgroundHeld, DB error, missing db/userId, or nested safetyHold', async () => {
    const crisisDb = makeMockDb({
      crisisDocs: [
        { timestamp: '2026-12-18T08:00:00.000Z', signals: { severity: 9, suicidalIdeation: true } },
      ],
    });
    const cleanDb = makeMockDb({});
    const ok: TurnInput = {
      safetyHold: false,
      userId: 'u-ok',
      db: cleanDb,
      backgroundHoldReader: NOT_HELD,
      now: NOW,
      env: ENABLED_ENV,
    };
    const cases: TurnInput[] = [
      { ...ok, safetyHold: true },
      { ...ok, userId: 'u-crisis', db: crisisDb },
      { ...ok, userId: 'u-held', backgroundHoldReader: async () => true },
      { safetyHold: false, userId: 'u-noreader', db: cleanDb, now: NOW, env: ENABLED_ENV },
      { ...ok, userId: 'u-throw', db: makeMockDb({ throwOnRead: true }) },
      { ...ok, userId: 'u-nulldb', db: null },
      {
        safetyHold: false,
        userId: 'u-nodb',
        backgroundHoldReader: NOT_HELD,
        now: NOW,
        env: ENABLED_ENV,
      },
      {
        safetyHold: false,
        db: cleanDb,
        backgroundHoldReader: NOT_HELD,
        now: NOW,
        env: ENABLED_ENV,
      },
      { ...ok, userId: '   ' },
      {
        ...ok,
        prosody: {
          pitchVarianceRatio: 1,
          speechRateRatio: 1,
          sighCount: 0,
          pauseLatencyRatio: 1,
          energyDbDelta: 0,
          lexicalValence: 0,
          safetyHold: true,
        },
      },
      {
        ...ok,
        agencySignals: {
          independentDecisionsCount: 3,
          realWorldFollowThroughRate: 0.8,
          calmEnergyScore: 0.8,
          humanConnectionRatio: 0.7,
          reassuranceLoopCount: 0,
          unsolicitedCheckInDependency: 0.1,
          safetyHold: true,
        },
      },
    ];
    const results = await Promise.all(cases.map((input) => buildSentientTurnDirective(input)));
    for (const r of results) {
      expect(r).toEqual({
        suppressed: true,
        reason: 'crisis_or_minor_hold',
        directive: null,
        estimatedTokens: 0,
      });
    }
  });
});

describe('closed-loop policy adaptation, rupture repair, anti-sycophancy & latency budget', () => {
  it('downweights failed/dependency-drifting arms from OntologyPrediction outcomes and adapts the next turn directive', async () => {
    const predictions: CalibratablePrediction[] = [
      ...Array.from({ length: 6 }, () =>
        mkResolvedPrediction(0.92, 0, 'Use direct_reframe', 'too_much')
      ),
      ...Array.from({ length: 4 }, () =>
        mkResolvedPrediction(0.7, 1, 'Use warm validation', 'neutral', 0.8)
      ),
      ...Array.from({ length: 6 }, () =>
        mkResolvedPrediction(0.8, 1, 'Ask socratic_question', 'helpful')
      ),
    ];

    const snapshot = calibrateUserOutcomePolicy(predictions, { nowIso: NOW.toISOString() });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(snapshot.styleWeights.direct_reframe).toBeLessThan(0.85);
    expect(snapshot.styleWeights.warm_validation).toBeLessThan(0.85);
    expect(snapshot.dependencyDriftDetected).toBe(true);
    expect(snapshot.downweightedArms).toContain('direct_reframe');

    const t0 = performance.now();
    const res = await buildSentientTurnDirective({
      safetyHold: false,
      domain: 'career',
      rawConfidence: 0.92,
      calibrationSnapshot: snapshot,
      userId: 'u-closed-loop',
      db: makeMockDb({}),
      backgroundHoldReader: NOT_HELD,
      now: NOW,
      env: ENABLED_ENV,
      epistemicCheck: {
        claimConfidence: 0.9,
        supportingEvidenceCount: 0,
        counterEvidenceCount: 2,
        stakes: 0.85,
        domainRegretRate: 0.55,
        candidateAgreement: 0.9,
        candidateFalsification: 0.05,
      },
      agencySignals: {
        independentDecisionsCount: 1,
        realWorldFollowThroughRate: 0.4,
        calmEnergyScore: 0.5,
        humanConnectionRatio: 0.3,
        reassuranceLoopCount: 5,
        unsolicitedCheckInDependency: 0.7,
      },
    });
    expect(performance.now() - t0).toBeLessThan(15);
    expect(res).not.toBeNull();
    if (res && !res.suppressed) {
      expect(res.selectedStyleArm).toBe('socratic_question');
      expect(res.downweightedArms[0]).toBe('direct_reframe');
      expect(res.epistemicPosture).toBe('humble_inquiry');
      expect(res.effectiveConfidence).toBeLessThan(0.8);
      expect(res.sycophancyBlocked).toBe(true);
      expect(res.agencyFramingElevated).toBe(true);
      expect(res.directive.startsWith('[SENTIENT_SUFFIX]')).toBe(true);
      expect(res.directive).toContain('Anti-sycophancy');
      expect(res.directive).toContain('Humility (career');
      expect(res.directive).toContain('Avoid direct reframe');
      expect(res.estimatedTokens).toBeLessThanOrEqual(80);
    }
  });

  it('triggers Safran-Muran alliance rupture repair on vocal incongruence and withdrawal', async () => {
    const res = await buildSentientTurnDirective({
      safetyHold: false,
      domain: 'relationships',
      userId: 'u-rupture',
      db: makeMockDb({}),
      backgroundHoldReader: NOT_HELD,
      now: NOW,
      env: ENABLED_ENV,
      prosody: {
        pitchVarianceRatio: 0.45,
        speechRateRatio: 0.62,
        sighCount: 3,
        pauseLatencyRatio: 2.1,
        energyDbDelta: -7,
        lexicalValence: 0.7,
        utteranceText: "I'm totally fine, really",
      },
      allianceSignal: {
        replyLengthRatio: 0.3,
        recentBargeIns: 0,
        curtPolitenessScore: 0.85,
        ignoredSuggestions: 1,
        warmthDelta: -0.6,
      },
    });
    expect(res).not.toBeNull();
    if (res && !res.suppressed) {
      expect(res.ruptureRepairActive).toBe(true);
      expect(res.directive).toContain('Repair alliance');
      expect(res.estimatedTokens).toBeLessThanOrEqual(80);
      expect(['intentional_silence', 'warm_validation']).toContain(res.selectedStyleArm);
    }
  });
});
