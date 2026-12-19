import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authMiddleware from '../../../api/auth-middleware.js';
import { handleFrontierLoopRoutes } from '../../../servers/api/routes/frontier-loop.js';
import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
} from '../../epistemic-repair/index.js';
import { runLongitudinalBehavioralEval } from '../../frontier-evals/index.js';
import { evaluateSheafCoherence } from '../../frontier-ontology/index.js';
import { fitPersonalSCM, simulateCounterfactual } from '../../personal-scm/index.js';
import {
  applyOvernightLoopConsolidation,
  buildFrontierTurnDirective,
  loadUserCognitiveState,
} from '../index.js';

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

describe('Sleep-Time Trajectory Distiller & Beyond-Frontier E2E Composition', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.FRONTIER_COGNITIVE_LOOP;
    delete process.env.FRONTIER_SLEEP_TRAJECTORY_DISTILLER;
  });

  it('distills low-uplift rupture and barge-in turns overnight and visibly shifts next-day live coaching', async () => {
    const baseState = await loadUserCognitiveState('user_stt_e2e', null);
    baseState.styleUplift.direct_reframe = 0.55;
    baseState.styleUplift.warm_validation = 0.25;

    // Single-concern control: without lowUpliftTraces, live directive keeps direct_reframe
    const withoutStt = applyOvernightLoopConsolidation(baseState, {
      observedDayEnergy: 0.55,
      observedDayStress: 0.5,
      observedDayCognitiveLoad: 0.45,
    });
    const controlDirective = buildFrontierTurnDirective(withoutStt.updatedState, {
      utteranceText: 'Thinking about the startup launch deadline again',
      observedEnergy: 0.6,
      observedStress: 0.45,
      observedCognitiveLoad: 0.4,
    });
    expect(withoutStt.distilledTrajectories).toBe(0);
    expect(controlDirective.selectedStyle).toBe('direct_reframe');

    // With STT distillation: rupture + barge-in turns synthesize golden playbooks, cautions, and flip style
    const withStt = applyOvernightLoopConsolidation(baseState, {
      observedDayEnergy: 0.35,
      observedDayStress: 0.85,
      observedDayCognitiveLoad: 0.8,
      lowUpliftTraces: [
        {
          id: 'rupture-1',
          trigger: 'startup launch deadline',
          styleUsed: 'direct_reframe',
          upliftDelta: -0.6,
          bargeIn: true,
          ruptureDetected: true,
          highStress: true,
        },
        {
          id: 'ok-turn',
          trigger: 'morning walk',
          styleUsed: 'micro_action',
          upliftDelta: 0.5,
          bargeIn: false,
          ruptureDetected: false,
          highStress: false,
        },
      ],
    });

    expect(withStt.distilledTrajectories).toBe(1);
    expect(
      withStt.updatedState.playbooks.some((p) => p.id.startsWith('stt-startup_launch_deadline'))
    ).toBe(true);
    expect(withStt.updatedState.cautions.length).toBeGreaterThan(0);
    expect(withStt.updatedState.styleUplift.warm_validation).toBeGreaterThan(
      baseState.styleUplift.warm_validation
    );
    expect(withStt.updatedState.styleUplift.direct_reframe).toBeLessThan(
      baseState.styleUplift.direct_reframe
    );

    const nextDayDirective = buildFrontierTurnDirective(withStt.updatedState, {
      utteranceText: 'Feeling tense about the startup launch deadline',
      observedEnergy: 0.25,
      observedStress: 0.85,
      observedCognitiveLoad: 0.8,
    });
    expect(nextDayDirective.restraintActive).toBe(true);
    expect(nextDayDirective.selectedStyle).toBe('warm_validation');
    expect(nextDayDirective.promptDirective).toContain('acknowledge how it landed');
    expect(nextDayDirective.promptDirective).toContain('Avoid:');
  });

  it('keeps consolidate endpoint byte-identical when FRONTIER_SLEEP_TRAJECTORY_DISTILLER is off and validates when on', async () => {
    vi.spyOn(authMiddleware, 'requireAuth').mockResolvedValue({
      userId: 'user_stt_route',
      isAdmin: false,
    } as Awaited<ReturnType<typeof authMiddleware.requireAuth>>);
    process.env.FRONTIER_COGNITIVE_LOOP = 'on';

    // Flag OFF ignores lowUpliftTraces completely (even malformed ones)
    const offRes = makeRes();
    await handleFrontierLoopRoutes(
      makeReq('POST', {
        observedDayEnergy: 0.5,
        observedDayStress: 0.5,
        observedDayCognitiveLoad: 0.5,
        lowUpliftTraces: 'ignored-when-flag-off',
      }),
      offRes.res,
      '/api/agents/cognitive-loop/consolidate'
    );
    expect(offRes.status()).toBe(200);
    const offBody = offRes.body() as Record<string, unknown>;
    expect(offBody.success).toBe(true);
    expect('distilledTrajectories' in offBody).toBe(false);

    // Flag ON validates traces strictly (malformed -> 400)
    process.env.FRONTIER_SLEEP_TRAJECTORY_DISTILLER = 'on';
    const badRes = makeRes();
    await handleFrontierLoopRoutes(
      makeReq('POST', {
        observedDayEnergy: 0.5,
        observedDayStress: 0.5,
        observedDayCognitiveLoad: 0.5,
        lowUpliftTraces: [{ trigger: '', styleUsed: 'invalid_arm' }],
      }),
      badRes.res,
      '/api/agents/cognitive-loop/consolidate'
    );
    expect(badRes.status()).toBe(400);

    // Flag ON distills valid traces cleanly
    const okRes = makeRes();
    await handleFrontierLoopRoutes(
      makeReq('POST', {
        observedDayEnergy: 0.4,
        observedDayStress: 0.8,
        observedDayCognitiveLoad: 0.75,
        lowUpliftTraces: [
          {
            id: 'barge-1',
            trigger: 'investor pitch prep',
            styleUsed: 'direct_reframe',
            upliftDelta: -0.45,
            bargeIn: true,
            ruptureDetected: false,
            highStress: true,
          },
        ],
      }),
      okRes.res,
      '/api/agents/cognitive-loop/consolidate'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({ success: true, distilledTrajectories: 1 });
  });

  it('validates end-to-end composition across merged Sheaf, Personal SCM, Epistemic/Rupture, STT, and 30d/365d Eval', async () => {
    // 1. Sheaf Coherence detects work vs sleep collision
    const sheaf = evaluateSheafCoherence(
      [
        { domain: 'work', state: [11], flexibility: [1] },
        { domain: 'sleep', state: [5.5], flexibility: [0.3] },
      ],
      [
        {
          id: 'day-budget',
          label: 'Work + sleep daily cap',
          sourceDomain: 'work',
          targetDomain: 'sleep',
          sourceMap: [[1]],
          targetMap: [[1]],
          offset: [15],
          mode: 'upper_bound',
          weight: 1,
        },
      ]
    );
    expect(sheaf.coherent).toBe(false);

    // 2. Personal SCM computes counterfactual uplift from reclaiming sleep
    const scm = fitPersonalSCM(
      {
        variables: ['sleep_hours', 'next_day_energy'],
        parents: { next_day_energy: ['sleep_hours'] },
      },
      [
        { sleep_hours: 5, next_day_energy: 0.35 },
        { sleep_hours: 6, next_day_energy: 0.5 },
        { sleep_hours: 7, next_day_energy: 0.68 },
        { sleep_hours: 8, next_day_energy: 0.84 },
        { sleep_hours: 5.5, next_day_energy: 0.42 },
        { sleep_hours: 7.5, next_day_energy: 0.76 },
      ]
    );
    const cf = simulateCounterfactual(
      scm,
      { sleep_hours: 5.5, next_day_energy: 0.42 },
      { sleep_hours: 7.5 }
    );
    expect(cf.deltas.next_day_energy).toBeGreaterThan(0.2);

    // 3. Epistemic Anti-Sycophancy + Alliance Rupture Engine catch blind spot & friction
    const epistemic = evaluateEpistemicAntiSycophancy({
      claimConfidence: 0.95,
      supportingEvidenceCount: 1,
      counterEvidenceCount: 0,
      stakes: 0.9,
      domainRegretRate: 0.55,
      candidateAgreement: 0.92,
      candidateFalsification: 0.05,
      domainLabel: 'schedule',
    });
    expect(epistemic.sycophancyBlocked).toBe(true);

    const rupture = assessAllianceRupture({
      replyLengthRatio: 0.2,
      recentBargeIns: 2,
      curtPolitenessScore: 0.85,
      ignoredSuggestions: 2,
      warmthDelta: -0.6,
    });
    expect(rupture.ruptureDetected).toBe(true);

    // 4. STT distills that rupture into overnight cognitive state
    const overnight = applyOvernightLoopConsolidation(
      await loadUserCognitiveState('user_full_e2e', null),
      {
        observedDayEnergy: 0.42,
        observedDayStress: 0.82,
        observedDayCognitiveLoad: 0.78,
        lowUpliftTraces: [
          {
            id: 'ep-rupture',
            trigger: 'late night sprint',
            styleUsed: 'direct_reframe',
            upliftDelta: -0.5,
            bargeIn: true,
            ruptureDetected: rupture.ruptureDetected,
            highStress: true,
          },
        ],
      }
    );
    expect(overnight.distilledTrajectories).toBe(1);

    // 5. Longitudinal 30d + 365d behavioral eval proves sustained win rate
    const eval30 = runLongitudinalBehavioralEval({
      horizonDays: 30,
      seed: 20270101,
    });
    const eval365 = runLongitudinalBehavioralEval({
      horizonDays: 365,
      seed: 20270101,
    });
    expect(eval30.aggregate.overallWinRate).toBe(1);
    expect(eval365.aggregate.overallWinRate).toBe(1);
  });
});
