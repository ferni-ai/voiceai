import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async () => ({ userId: 'uid-sleep-1', isAdmin: false })),
}));

import { evaluateSurpriseGate, runSleepTimeConsolidation } from '../index.js';
import { handleFrontierSleepRoutes } from '../../../servers/api/routes/frontier-sleep.js';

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

describe('Titans-Style KL Surprise Gate', () => {
  const baselinePrior = {
    expectedDist: { calm: 0.75, focused: 0.2, stressed: 0.05 },
    expectedMean: 0.7,
    expectedStd: 0.15,
  };

  it('skips routine predictable chatter with near-zero KL and prediction error', () => {
    const decision = evaluateSurpriseGate(baselinePrior, {
      observedDist: { calm: 0.74, focused: 0.21, stressed: 0.05 },
      observedValue: 0.71,
    });
    expect(decision.action).toBe('skip_routine');
    expect(decision.writeStrength).toBe(0);
    expect(decision.triggerBeliefDrift).toBe(false);
  });

  it('deep-encodes high-KL anomalies and triggers belief drift', () => {
    const decision = evaluateSurpriseGate(baselinePrior, {
      observedDist: { calm: 0.05, focused: 0.1, stressed: 0.85 },
      observedValue: 0.15,
    });
    expect(decision.klDivergence).toBeGreaterThan(1.5);
    expect(decision.action).toBe('deep_encode');
    expect(decision.writeStrength).toBeGreaterThan(0.8);
    expect(decision.triggerBeliefDrift).toBe(true);
  });
});

describe('Sleep-Time Consolidation & Personal Playbook Distillation', () => {
  it('skips routine noise, compiles repeated wins into playbooks, and records failure cautions', () => {
    const prior = { expectedDist: { calm: 0.8, stressed: 0.2 } };
    const result = runSleepTimeConsolidation(
      [
        {
          id: 'ep_routine',
          triggerKey: 'morning_coffee',
          triggerLabel: 'morning coffee check-in',
          steps: ['say hi'],
          toneUsed: 'warm',
          outcome: 0.1,
          observedDist: { calm: 0.8, stressed: 0.2 },
          timestampMs: 1000,
        },
        {
          id: 'ep_board_1',
          triggerKey: 'board-prep',
          triggerLabel: 'board meeting prep',
          steps: ['list 3 risks', 'draft 2-minute opener'],
          toneUsed: 'direct',
          outcome: 0.8,
          observedDist: { calm: 0.2, stressed: 0.8 },
          timestampMs: 2000,
        },
        {
          id: 'ep_board_2',
          triggerKey: 'board-prep',
          triggerLabel: 'board meeting prep',
          steps: ['list 3 risks', 'rehearse tough Q&A'],
          toneUsed: 'direct',
          outcome: 0.9,
          observedDist: { calm: 0.3, stressed: 0.7 },
          timestampMs: 3000,
        },
        {
          id: 'ep_late_nudge',
          triggerKey: 'late_night_admin',
          triggerLabel: 'late night inbox triage',
          steps: ['push 5 tasks'],
          toneUsed: 'urgent',
          outcome: -0.7,
          observedDist: { calm: 0.1, stressed: 0.9 },
          timestampMs: 4000,
        },
      ],
      prior
    );

    expect(result.replayedCount).toBe(4);
    expect(result.skippedRoutineCount).toBe(1);
    expect(result.highSurpriseIds).toContain('ep_board_1');
    expect(result.distilledPlaybooks).toHaveLength(1);
    expect(result.distilledPlaybooks[0]).toMatchObject({
      playbookId: 'pb_board-prep',
      preferredTone: 'direct',
      sampleCount: 2,
      successRate: 1,
    });
    expect(result.cautionLessons).toHaveLength(1);
    expect(result.cautionLessons[0]?.avoidTone).toBe('urgent');
    expect(result.nextDayBrief.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Frontier Sleep HTTP routes (flag-off parity and live execution)', () => {
  afterEach(() => {
    delete process.env.FRONTIER_SLEEP_PLAYBOOKS;
  });

  it('returns false immediately when FRONTIER_SLEEP_PLAYBOOKS is off', async () => {
    const res = makeRes();
    expect(
      await handleFrontierSleepRoutes(makeReq('POST', {}), res.res, '/api/twin/surprise-gate')
    ).toBe(false);
  });

  it('evaluates surprise gate and sleep consolidation when flag is on', async () => {
    process.env.FRONTIER_SLEEP_PLAYBOOKS = 'on';

    const gateRes = makeRes();
    await handleFrontierSleepRoutes(
      makeReq('POST', {
        prior: { expectedDist: { calm: 0.9, stressed: 0.1 } },
        observation: { observedDist: { calm: 0.1, stressed: 0.9 } },
      }),
      gateRes.res,
      '/api/twin/surprise-gate'
    );
    expect(gateRes.status()).toBe(200);
    expect(gateRes.body()).toMatchObject({ success: true, decision: { action: 'deep_encode' } });

    const sleepRes = makeRes();
    await handleFrontierSleepRoutes(
      makeReq('POST', {
        prior: { expectedDist: { calm: 0.8, stressed: 0.2 } },
        episodes: [],
      }),
      sleepRes.res,
      '/api/twin/sleep-consolidation'
    );
    expect(sleepRes.status()).toBe(200);
    expect(sleepRes.body()).toMatchObject({ success: true, result: { replayedCount: 0 } });
  });

  it('returns 400 when a literal JSON null body is posted with flag on', async () => {
    process.env.FRONTIER_SLEEP_PLAYBOOKS = 'on';
    const nullRes = makeRes();
    await handleFrontierSleepRoutes(makeReq('POST', null), nullRes.res, '/api/twin/surprise-gate');
    expect(nullRes.status()).toBe(400);
  });
});
