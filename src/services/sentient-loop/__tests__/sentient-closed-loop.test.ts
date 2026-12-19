import { describe, expect, it, vi } from 'vitest';
import {
  calibrateByDomain,
  computeDomainCalibration,
  shrinkConfidence,
  type CalibrationOutcomePair,
  type DomainCalibrationMetrics,
} from '../brier-calibration.js';
import {
  buildSentientTurnDirective,
  calibrateUserOutcomePolicy,
} from '../closed-loop-orchestrator.js';
import type {
  CrisisReadDb,
  ResolvedOutcomeRecord,
  SentientCalibrationSnapshot,
  SentientTurnDirectiveResult,
  SentientTurnInput,
} from '../sentient-types.js';

const ENABLED_ENV = { SENTIENT_CLOSED_LOOP_ENGINE: 'on' } as const;
const NOW = new Date('2026-12-19T12:00:00.000Z');
const NOT_HELD = async () => false;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

describe('SENTIENT_CLOSED_LOOP_ENGINE flag & fail-closed safety gate', () => {
  it('returns null with zero DB or hold reads when flag is off', async () => {
    const collectionSpy = vi.fn();
    const holdSpy = vi.fn(NOT_HELD);
    const db: CrisisReadDb = { collection: collectionSpy };
    const base: SentientTurnInput = { userId: 'u-off', db, backgroundHoldReader: holdSpy };

    expect(await buildSentientTurnDirective({ ...base, env: {} })).toBeNull();
    expect(
      await buildSentientTurnDirective({ ...base, env: { SENTIENT_CLOSED_LOOP_ENGINE: 'off' } })
    ).toBeNull();
    expect(collectionSpy).not.toHaveBeenCalled();
    expect(holdSpy).not.toHaveBeenCalled();
  });

  it('fails closed on recent crisis_signals doc, backgroundHeld, DB read throw, or null DB', async () => {
    const crisisDb = makeMockDb({
      crisisDocs: [
        { timestamp: '2026-12-18T08:00:00.000Z', signals: { severity: 9, suicidalIdeation: true } },
      ],
    });
    const cleanDb = makeMockDb({});
    const cases: SentientTurnInput[] = [
      {
        userId: 'u-crisis',
        db: crisisDb,
        backgroundHoldReader: NOT_HELD,
        now: NOW,
        env: ENABLED_ENV,
      },
      {
        userId: 'u-held',
        db: cleanDb,
        backgroundHoldReader: async () => true,
        now: NOW,
        env: ENABLED_ENV,
      },
      { userId: 'u-noreader', db: cleanDb, now: NOW, env: ENABLED_ENV },
      {
        userId: 'u-throw',
        db: makeMockDb({ throwOnRead: true }),
        backgroundHoldReader: NOT_HELD,
        now: NOW,
        env: ENABLED_ENV,
      },
      { userId: 'u-nulldb', db: null, backgroundHoldReader: NOT_HELD, now: NOW, env: ENABLED_ENV },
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

describe('brier-calibration exact math & 200-trial Monte Carlo verification', () => {
  it('computes exact Brier, BSS, and 5-bin ECE for calibrated, overconfident, and cold-start cohorts', () => {
    const perfectPairs: CalibrationOutcomePair[] = [
      ...Array.from({ length: 9 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      { predictedProb: 0.9, realizedOutcome: 0 },
      { predictedProb: 0.1, realizedOutcome: 1 },
      ...Array.from({ length: 9 }, () => ({ predictedProb: 0.1, realizedOutcome: 0 as const })),
    ];
    const perfect: DomainCalibrationMetrics = computeDomainCalibration(perfectPairs, {
      domain: 'career',
    });
    expect(perfect).toMatchObject({
      brierScore: 0.09,
      climatologyBrier: 0.25,
      brierSkillScore: 0.64,
      ece: 0,
      overconfidenceBias: 0,
      epistemicPosture: 'grounded_confident',
      evidenceStatus: 'calibrated',
    });

    const overconfPairs: CalibrationOutcomePair[] = [
      ...Array.from({ length: 10 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      ...Array.from({ length: 10 }, () => ({ predictedProb: 0.9, realizedOutcome: 0 as const })),
    ];
    const overconf = computeDomainCalibration(overconfPairs, { domain: 'finance' });
    expect(overconf).toMatchObject({
      brierScore: 0.41,
      climatologyBrier: 0.25,
      brierSkillScore: -0.64,
      ece: 0.4,
      overconfidenceBias: 0.4,
      epistemicPosture: 'humble_inquiry',
    });
    expect(shrinkConfidence(0.92, overconf)).toBeLessThanOrEqual(overconf.confidenceCap);

    const cold = computeDomainCalibration([], { domain: 'health' });
    expect(cold).toMatchObject({
      sampleCount: 0,
      evidenceStatus: 'insufficient_evidence',
      epistemicPosture: 'calibrated_tentative',
    });
    expect(cold.confidenceCap).toBeLessThanOrEqual(0.65);
    expect([cold.brierScore, cold.brierSkillScore, cold.ece].every(Number.isFinite)).toBe(true);
    expect(shrinkConfidence(0.95, cold)).toBeLessThanOrEqual(0.65);

    const grouped = calibrateByDomain([
      { predictedProb: 1, realizedOutcome: 1, domain: 'AllOne' },
      { predictedProb: 1, realizedOutcome: 1, domain: 'AllOne' },
    ]);
    expect(Number.isFinite(grouped.allone?.brierSkillScore)).toBe(true);
  });

  it('proves over 200 Monte Carlo trials that calibrated forecasts hit BSS > 0.25 & ECE < 0.08 while overconfident forecasts trigger humble_inquiry', () => {
    const rand = mulberry32(20261219);
    const calPairs: CalibrationOutcomePair[] = [];
    const overPairs: CalibrationOutcomePair[] = [];
    for (let i = 0; i < 200; i += 1) {
      const trueP = rand() < 0.5 ? 0.1 + 0.15 * rand() : 0.75 + 0.15 * rand();
      const y: 0 | 1 = rand() < trueP ? 1 : 0;
      calPairs.push({ predictedProb: trueP, realizedOutcome: y });
      overPairs.push({ predictedProb: Math.min(0.98, trueP + 0.3), realizedOutcome: y });
    }
    const cal = computeDomainCalibration(calPairs, { domain: 'habits' });
    const over = computeDomainCalibration(overPairs, { domain: 'habits' });
    expect(cal.brierSkillScore).toBeGreaterThan(0.25);
    expect(cal.ece).toBeLessThan(0.08);
    expect(cal.epistemicPosture).toBe('grounded_confident');
    expect(over.epistemicPosture).toBe('humble_inquiry');
    expect(over.overconfidenceBias).toBeGreaterThan(0.12);
    expect(over.shrinkageFactor).toBeLessThan(cal.shrinkageFactor);
    expect(shrinkConfidence(0.9, over)).toBeLessThan(shrinkConfidence(0.9, cal));
  });
});

describe('closed-loop policy adaptation, rupture repair, anti-sycophancy & latency budget', () => {
  it('downweights failed/dependency-drifting arms after outcome attribution and adapts the next turn directive', async () => {
    const mk = (
      predictedProb: number,
      realizedOutcome: 0 | 1,
      styleArm: ResolvedOutcomeRecord['styleArm'],
      realizedUplift: number,
      dependencyDrift?: number
    ): ResolvedOutcomeRecord => ({
      predictedProb,
      realizedOutcome,
      styleArm,
      domain: 'career',
      realizedUplift,
      dependencyDrift,
    });
    const records: ResolvedOutcomeRecord[] = [
      ...Array.from({ length: 6 }, () => mk(0.92, 0, 'direct_reframe', -0.65)),
      ...Array.from({ length: 4 }, () => mk(0.7, 1, 'warm_validation', 0.1, 0.8)),
      ...Array.from({ length: 6 }, () => mk(0.8, 1, 'socratic_question', 0.6)),
    ];

    const snapshot: SentientCalibrationSnapshot = calibrateUserOutcomePolicy(records, {
      nowIso: NOW.toISOString(),
    });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(snapshot.styleWeights.direct_reframe).toBeLessThan(0.85);
    expect(snapshot.styleWeights.warm_validation).toBeLessThan(0.85);
    expect(snapshot.dependencyDriftDetected).toBe(true);
    expect(snapshot.downweightedArms).toContain('direct_reframe');

    const t0 = performance.now();
    const res: SentientTurnDirectiveResult | null = await buildSentientTurnDirective({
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
