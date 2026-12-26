import { describe, expect, it } from 'vitest';
import {
  getStyleProfile,
  inspectCallerStyleProfile,
  NEUTRAL_STYLE,
  resetCallerStyleProfile,
  writeStyleProfile,
} from '../../../agents/personas/style-profile.js';
import {
  loadCallerEndpointingPolicy,
  resolveCallerEndpointing,
} from '../../../agents/shared/turn-patience.js';
import { runNightlyStyleLearnerForUser } from '../../../jobs/nightly-style-learner.js';
import {
  applyPolicyLearningStep,
  createNeutralInteractionPolicy,
  DEFAULT_ENDPOINTING_POLICY,
  evaluatePreActionClarification,
  type DelayedOutcomeObservation,
  type EndpointingCallSignal,
  type NightlyAdaptationInput,
} from '../index.js';

function createInMemoryFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  const writes: string[] = [];
  const reads: string[] = [];

  const makeDoc = (path: string): Record<string, unknown> => ({
    path,
    get: async () => {
      reads.push(path);
      return { exists: docs.has(path), data: () => docs.get(path) };
    },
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

  return { db, docs, writes, reads };
}

const STRONG_OBSERVATION: DelayedOutcomeObservation = {
  delayWindowDays: 14,
  activityCompletionRate: 0.88,
  bdiDriftReduction: 0.65,
  sleepHrvStability: 0.82,
  offlineSocialVitality: 0.8,
  bargeInRate: 0.04,
  selfRepairRate: 0.04,
  retractedByUserRate: 0.0,
};

const PATIENT_ENDPOINTING_SIGNAL: EndpointingCallSignal = {
  prematureCutoffRate: 0.25,
  longWaitFrictionRate: 0.02,
  meanPauseMs: 1450,
  bargeInRate: 0.05,
  delayedRewardScore: 0.6,
};

const STEADY_ENDPOINTING_SIGNAL: EndpointingCallSignal = {
  prematureCutoffRate: 0.02,
  longWaitFrictionRate: 0.02,
  meanPauseMs: 1350,
  bargeInRate: 0.04,
  delayedRewardScore: 0.6,
};

describe('PAHF + ID-TAP style-profile & endpointing learner', () => {
  it('converges within <= 10 calls with strictly bounded per-step drift', () => {
    let profile = createNeutralInteractionPolicy('2026-12-01T00:00:00.000Z');
    const targetCandidate = {
      directness: 0.72,
      challenge_tolerance: 0.66,
      utterance_brevity: 0.68,
      socratic_vs_directive: 0.62,
      humor_density: 0.58,
    };

    const preFirst = evaluatePreActionClarification(profile.uncertainty, profile.callsObserved);
    expect(preFirst.shouldClarify).toBe(true);

    const preCooldown = evaluatePreActionClarification(
      profile.uncertainty,
      profile.callsObserved,
      true
    );
    expect(preCooldown.shouldClarify).toBe(false);

    for (let call = 1; call <= 10; call++) {
      const prevEnd = profile.endpointing.endThreshold;
      const prevSilence = profile.endpointing.pauseHold.silenceMs;
      const input: NightlyAdaptationInput = {
        observation: STRONG_OBSERVATION,
        endpointingSignal: call <= 3 ? PATIENT_ENDPOINTING_SIGNAL : STEADY_ENDPOINTING_SIGNAL,
        candidatePolicy: targetCandidate,
        preferredOutreachHour: 18,
        nowIso: `2026-12-${String(call).padStart(2, '0')}T03:00:00.000Z`,
      };
      const outcome = applyPolicyLearningStep(
        profile,
        input,
        { minorHeld: false, activeCrisis: false, guardReadable: true },
        true
      );
      expect(outcome.status).toBe('updated');
      expect(outcome.profile.lastDrift).toBeLessThanOrEqual(0.12);
      expect(Math.abs(outcome.profile.endpointing.endThreshold - prevEnd)).toBeLessThanOrEqual(
        0.0451
      );
      expect(
        Math.abs(outcome.profile.endpointing.pauseHold.silenceMs - prevSilence)
      ).toBeLessThanOrEqual(180);
      profile = outcome.profile;
    }

    expect(profile.callsObserved).toBe(10);
    expect(profile.converged).toBe(true);
    expect(profile.endpointing.converged).toBe(true);
    expect(profile.dimensions.directness).toBeGreaterThan(0.55);
    expect(profile.circadianOutreachWindow.startHour).toBe(16);
    expect(profile.circadianOutreachWindow.endHour).toBe(21);
    expect(profile.replyLength).toBeGreaterThanOrEqual(0.5);
    expect(profile.replyLength).toBeLessThanOrEqual(1.5);

    const preAfter = evaluatePreActionClarification(profile.uncertainty, profile.callsObserved);
    expect(preAfter.shouldClarify).toBe(false);
  });

  it('keeps flag-off behavior byte-identical with zero Firestore writes or reads', async () => {
    const { db, writes, reads } = createInMemoryFirestore();
    const envOff = { STYLE_PROFILE_LEARNER: 'off', PER_CALLER_ENDPOINTING: 'off' };

    const summary = await runNightlyStyleLearnerForUser(
      'sam-rivera-001',
      {
        observation: STRONG_OBSERVATION,
        endpointingSignal: PATIENT_ENDPOINTING_SIGNAL,
      },
      { firestore: db, env: envOff }
    );
    expect(summary.result.status).toBe('flag_off');
    expect(summary.result.wrote).toBe(false);
    expect(summary.endpointingOverrides.personalized).toBe(false);
    expect(summary.endpointingOverrides.endThreshold).toBe(DEFAULT_ENDPOINTING_POLICY.endThreshold);
    expect(writes).toEqual([]);
    expect(reads).toEqual([]);

    const loadedEnd = await loadCallerEndpointingPolicy('sam-rivera-001', envOff, db);
    expect(loadedEnd).toBeNull();
    expect(reads).toEqual([]);

    const baseHold = { silenceMs: 1100, leadMs: 420, maxMs: 2400 };
    const resolved = resolveCallerEndpointing(0.2, baseHold, DEFAULT_ENDPOINTING_POLICY, envOff);
    expect(resolved).toEqual({ endThreshold: 0.2, pauseHold: baseHold, personalized: false });
    expect(getStyleProfile({ userData: { userId: 'sam-rivera-001' } }, {})).toBe(NEUTRAL_STYLE);
  });

  it('fails closed (zero writes) on minorHeld, activeCrisis, and unreadable safety guards', async () => {
    const envOn = { STYLE_PROFILE_LEARNER: 'on', PER_CALLER_ENDPOINTING: 'on' };
    const input: NightlyAdaptationInput = {
      observation: STRONG_OBSERVATION,
      endpointingSignal: PATIENT_ENDPOINTING_SIGNAL,
      candidatePolicy: { directness: 0.8 },
    };

    const minorHoldStore = createInMemoryFirestore({
      'minor_care_holds/sam-minor-1': { heldUntil: '2027-01-01T00:00:00.000Z' },
      'bogle_users/sam-minor-1': { name: 'Sam Rivera' },
    });
    const minorRes = await runNightlyStyleLearnerForUser('sam-minor-1', input, {
      firestore: minorHoldStore.db,
      env: envOn,
    });
    expect(minorRes.result.status).toBe('blocked');
    expect(minorRes.result.reason).toBe('minor_held');
    expect(minorRes.result.wrote).toBe(false);
    expect(minorHoldStore.writes).toEqual([]);

    const directWriteBlocked = await writeStyleProfile(
      'sam-minor-1',
      createNeutralInteractionPolicy(),
      { firestore: minorHoldStore.db, env: envOn }
    );
    expect(directWriteBlocked.wrote).toBe(false);
    expect(directWriteBlocked.reason).toBe('minor_held');
    expect(minorHoldStore.writes).toEqual([]);

    const crisisStore = createInMemoryFirestore({
      'bogle_users/sam-crisis-1': { activeCrisis: true },
    });
    const crisisRes = await runNightlyStyleLearnerForUser('sam-crisis-1', input, {
      firestore: crisisStore.db,
      env: envOn,
    });
    expect(crisisRes.result.status).toBe('blocked');
    expect(crisisRes.result.reason).toBe('active_crisis');
    expect(crisisStore.writes).toEqual([]);

    const brokenDb = {
      collection: () => ({
        doc: () => ({
          get: async () => {
            throw new Error('firestore unavailable');
          },
        }),
      }),
    } as unknown as FirebaseFirestore.Firestore;
    const unreadableRes = await runNightlyStyleLearnerForUser('sam-unreadable-1', input, {
      firestore: brokenDb,
      env: envOn,
    });
    expect(unreadableRes.result.status).toBe('blocked');
    expect(unreadableRes.result.reason).toBe('guard_unreadable');
  });

  it('persists, inspects, resolves endpointing, and cleanly resets caller policy', async () => {
    const store = createInMemoryFirestore({
      'bogle_users/sam-adult-1': { minorHeld: false, activeCrisis: false },
    });
    const envOn = { STYLE_PROFILE_LEARNER: 'on', PER_CALLER_ENDPOINTING: 'on' };

    const summary = await runNightlyStyleLearnerForUser(
      'sam-adult-1',
      {
        observation: STRONG_OBSERVATION,
        endpointingSignal: PATIENT_ENDPOINTING_SIGNAL,
        candidatePolicy: { directness: 0.78, humor_density: 0.64 },
        nowIso: '2026-12-09T05:00:00.000Z',
      },
      { firestore: store.db, env: envOn }
    );

    expect(summary.result.status).toBe('updated');
    expect(summary.result.wrote).toBe(true);
    expect(store.docs.has('bogle_users/sam-adult-1/style_profile/current')).toBe(true);
    expect(store.docs.has('bogle_users/sam-adult-1/style_profile/endpointing')).toBe(true);
    expect(summary.endpointingOverrides.personalized).toBe(true);

    const inspected = await inspectCallerStyleProfile('sam-adult-1', store.db);
    expect(inspected.canReset).toBe(true);
    expect(inspected.dimensions).toHaveLength(5);
    expect(inspected.callsObserved).toBe(1);

    const loadedEnd = await loadCallerEndpointingPolicy('sam-adult-1', envOn, store.db);
    expect(loadedEnd).not.toBeNull();
    expect(loadedEnd?.callsObserved).toBe(1);

    const reset = await resetCallerStyleProfile(
      'sam-adult-1',
      store.db,
      '2026-12-09T06:00:00.000Z'
    );
    expect(reset.callsObserved).toBe(0);
    expect(reset.dimensions.directness).toBe(0.5);
    expect(reset.endpointing.endThreshold).toBe(DEFAULT_ENDPOINTING_POLICY.endThreshold);
    expect(reset.resetAt).toBe('2026-12-09T06:00:00.000Z');
  });
});
