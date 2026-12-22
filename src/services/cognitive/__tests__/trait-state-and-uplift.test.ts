import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async () => ({ userId: 'uid-coach-1', isAdmin: false })),
}));

import {
  conformalInterval,
  createInitialTraitState,
  createUpliftBandit,
  rankActiveInferenceQuestions,
  recordDelayedOutcome,
  selectCoachingMove,
  toCoachingContextVector,
  updateTraitState,
} from '../index.js';
import { handleFrontierCoachingRoutes } from '../../../servers/api/routes/frontier-coaching.js';

function makeReq(method: string, body: unknown): IncomingMessage {
  const stream = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  stream.method = method;
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Trait-State Bayesian Kalman Filter & Conformal Calibration', () => {
  it('adapts fast live state to a tough day while preserving stable trait beliefs', () => {
    const t0 = 1_765_900_000_000;
    let snap = createInitialTraitState(t0);

    // Establish a consistent high-challenge trait across 8 days
    for (let day = 1; day <= 8; day++) {
      snap = updateTraitState(snap, {
        traitSignals: { challengeAppetite: 0.85 },
        stateSignals: { stressLevel: 0.25 },
        sleepHours: 8,
        meetingCountToday: 2,
        observedAtMs: t0 + day * 86_400_000,
      });
    }
    const establishedTrait = snap.traits.challengeAppetite.mean;
    const baselineEnergy = snap.liveState.energyReserve.mean;
    expect(establishedTrait).toBeGreaterThan(0.75);
    expect(baselineEnergy).toBeGreaterThan(0.8);

    // Single terrible day: 4 hours sleep, 7 meetings, low challenge signal
    const stressed = updateTraitState(snap, {
      traitSignals: { challengeAppetite: 0.1 },
      stateSignals: { stressLevel: 0.95 },
      sleepHours: 4,
      meetingCountToday: 7,
      observedAtMs: t0 + 9 * 86_400_000,
    });

    // Live state reacts strongly immediately; stable trait barely shifts
    expect(stressed.liveState.stressLevel.mean).toBeGreaterThan(0.7);
    expect(stressed.liveState.energyReserve.mean).toBeLessThan(0.35);
    expect(stressed.liveState.cognitiveLoad.mean).toBeGreaterThan(0.65);
    expect(Math.abs(stressed.traits.challengeAppetite.mean - establishedTrait)).toBeLessThan(0.15);

    const interval = conformalInterval(stressed.traits.challengeAppetite);
    expect(interval.lower).toBeLessThanOrEqual(interval.mean);
    expect(interval.upper).toBeGreaterThanOrEqual(interval.mean);
    expect(toCoachingContextVector(stressed)).toHaveLength(5);
  });
});

describe('Delayed-Feedback Causal Uplift Bandit & Active Inference Scorer', () => {
  it('converges to intentional_silence when high-stress nudging has negative uplift', () => {
    let bandit = createUpliftBandit(5, 0.25);
    const highStressCtx = [1, 0.2, 0.9, 0.85, 0.7];

    for (let i = 0; i < 12; i++) {
      bandit = recordDelayedOutcome(bandit, 'direct_challenge', highStressCtx, -0.5);
      bandit = recordDelayedOutcome(bandit, 'socratic_question', highStressCtx, -0.2);
      bandit = recordDelayedOutcome(bandit, 'warm_reflection', highStressCtx, 0.1);
      bandit = recordDelayedOutcome(bandit, 'micro_step', highStressCtx, -0.1);
      bandit = recordDelayedOutcome(bandit, 'intentional_silence', highStressCtx, 0.65);
    }

    const selection = selectCoachingMove(bandit, highStressCtx);
    expect(selection.chosenArm).toBe('intentional_silence');
    const challengeEst = selection.estimates.find((e) => e.arm === 'direct_challenge')!;
    expect(challengeEst.upliftVsSilence).toBeLessThan(-0.5);
  });

  it('converges to socratic_question when calm context yields positive uplift over silence', () => {
    let bandit = createUpliftBandit(5, 0.2);
    const calmCtx = [1, 0.85, 0.2, 0.3, 0.8];

    for (let i = 0; i < 12; i++) {
      bandit = recordDelayedOutcome(bandit, 'socratic_question', calmCtx, 0.85);
      bandit = recordDelayedOutcome(bandit, 'intentional_silence', calmCtx, 0.15);
      bandit = recordDelayedOutcome(bandit, 'warm_reflection', calmCtx, 0.3);
      bandit = recordDelayedOutcome(bandit, 'micro_step', calmCtx, 0.4);
      bandit = recordDelayedOutcome(bandit, 'direct_challenge', calmCtx, 0.5);
    }

    const selection = selectCoachingMove(bandit, calmCtx);
    expect(selection.chosenArm).toBe('socratic_question');
    const soc = selection.estimates.find((e) => e.arm === 'socratic_question')!;
    expect(soc.upliftVsSilence).toBeGreaterThan(0.4);
  });

  it('ranks questions by Active Inference expected free energy reduction', () => {
    const ranked = rankActiveInferenceQuestions([
      {
        id: 'q_low',
        question: 'Did you check email?',
        epistemicGain: 0.1,
        pragmaticValue: 0.2,
        frictionCost: 0.4,
      },
      {
        id: 'q_high',
        question: 'What assumption makes Friday feel non-negotiable?',
        epistemicGain: 0.9,
        pragmaticValue: 0.85,
        frictionCost: 0.15,
      },
    ]);
    expect(ranked[0]?.id).toBe('q_high');
    expect(ranked[0]!.freeEnergyReduction).toBeGreaterThan(ranked[1]!.freeEnergyReduction);
  });
});

describe('Frontier Coaching HTTP routes (flag-off parity and live execution)', () => {
  afterEach(() => {
    delete process.env.FRONTIER_CAUSAL_COACHING;
  });

  it('returns false immediately when FRONTIER_CAUSAL_COACHING is off', async () => {
    const res = makeRes();
    const handled = await handleFrontierCoachingRoutes(
      makeReq('POST', {}),
      res.res,
      '/api/frontier/coaching/state'
    );
    expect(handled).toBe(false);
  });

  it('runs state update and uplift selection when flag is on', async () => {
    process.env.FRONTIER_CAUSAL_COACHING = 'on';

    const stateRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', { observation: { sleepHours: 7.5, meetingCountToday: 3 } }),
      stateRes.res,
      '/api/frontier/coaching/state'
    );
    expect(stateRes.status()).toBe(200);
    expect(stateRes.body()).toMatchObject({ success: true });

    const upliftRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', {
        contextVector: [1, 0.8, 0.2, 0.3, 0.7],
        outcome: { arm: 'socratic_question', reward: 0.8 },
        questionCandidates: [
          {
            id: 'q1',
            question: 'What feels clearest right now?',
            epistemicGain: 0.7,
            pragmaticValue: 0.6,
            frictionCost: 0.1,
          },
        ],
      }),
      upliftRes.res,
      '/api/frontier/coaching/uplift'
    );
    expect(upliftRes.status()).toBe(200);
    expect(upliftRes.body()).toMatchObject({ success: true });

    const nullRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/frontier/coaching/uplift'
    );
    expect(nullRes.status()).toBe(400);

    // Oversized dim must be rejected with 400 before any allocation
    const hugeDimRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', { bandit: { dim: 300_000_000, alpha: 0.5, arms: {} } }),
      hugeDimRes.res,
      '/api/frontier/coaching/uplift'
    );
    expect(hugeDimRes.status()).toBe(400);

    // Missing arm in bandit.arms must return 400
    const missingArmRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', {
        bandit: {
          dim: 2,
          alpha: 0.5,
          arms: {
            socratic_question: {
              aInv: [
                [1, 0],
                [0, 1],
              ],
              b: [0, 0],
              pulls: 0,
            },
          },
        },
      }),
      missingArmRes.res,
      '/api/frontier/coaching/uplift'
    );
    expect(missingArmRes.status()).toBe(400);

    // Malformed snapshot must return 400
    const badSnapRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', { snapshot: { updatedAtMs: 123, traits: {}, liveState: {} } }),
      badSnapRes.res,
      '/api/frontier/coaching/state'
    );
    expect(badSnapRes.status()).toBe(400);

    // Oversized questionCandidates (> 32) must return 400
    const tooManyQsRes = makeRes();
    await handleFrontierCoachingRoutes(
      makeReq('POST', {
        questionCandidates: Array.from({ length: 33 }, (_, i) => ({
          id: `q${i}`,
          question: 'How are you?',
          epistemicGain: 0.5,
          pragmaticValue: 0.5,
          frictionCost: 0.1,
        })),
      }),
      tooManyQsRes.res,
      '/api/frontier/coaching/uplift'
    );
    expect(tooManyQsRes.status()).toBe(400);
  });
});
