import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { runLongitudinalBehavioralEval } from '../longitudinal-harness.js';
import { handleFrontierEvalRoutes } from '../../../servers/api/routes/frontier-evals.js';

function makeMockReq(method: string, body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json' };
  if (body !== undefined) {
    void Promise.resolve().then(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  }
  return req;
}

function makeMockRes(): { res: ServerResponse; status: () => number; body: () => string } {
  let code = 0;
  let payload = '';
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
      if (chunk) payload += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => payload };
}

describe('Frontier 2027 Longitudinal Better-Than-Human Eval Harness', () => {
  const originalFlag = process.env.FRONTIER_LONGITUDINAL_EVAL;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.FRONTIER_LONGITUDINAL_EVAL;
    } else {
      process.env.FRONTIER_LONGITUDINAL_EVAL = originalFlag;
    }
  });

  it('demonstrates clear 30-day behavioral wins across all four personas', () => {
    const result = runLongitudinalBehavioralEval({ horizonDays: 30, seed: 20270101 });
    expect(result.horizonDays).toBe(30);
    expect(result.personas).toHaveLength(4);
    expect(result.aggregate.overallWinRate).toBe(1);
    expect(result.aggregate.meanCoachingUpliftDelta).toBeGreaterThan(0.08);
    expect(result.aggregate.meanFalseNudgeReductionPct).toBeGreaterThanOrEqual(70);
    expect(result.aggregate.meanBurnoutEarlyWarningDays).toBeGreaterThanOrEqual(1);
    expect(result.aggregate.meanRegretPreventionRate).toBeGreaterThanOrEqual(0.25);
  });

  it('sustains compounding 365-day regret prevention and uplift over static baseline', () => {
    const result = runLongitudinalBehavioralEval({ horizonDays: 365, seed: 20270101 });
    expect(result.horizonDays).toBe(365);
    expect(result.aggregate.overallWinRate).toBe(1);
    expect(result.aggregate.meanCoachingUpliftDelta).toBeGreaterThan(0.1);
    expect(result.aggregate.meanRegretPreventionRate).toBeGreaterThanOrEqual(0.45);
    for (const report of result.personas) {
      expect(report.frontierWon).toBe(true);
      expect(report.frontierRegrets).toBeLessThan(report.baselineRegrets);
    }
  });

  it('is 100% deterministic for identical seed and options', () => {
    const first = runLongitudinalBehavioralEval({ horizonDays: 30, seed: 424242 });
    const second = runLongitudinalBehavioralEval({ horizonDays: 30, seed: 424242 });
    expect(first).toEqual(second);
  });

  it('preserves byte-identical flag-off parity and validates flag-on requests', async () => {
    delete process.env.FRONTIER_LONGITUDINAL_EVAL;
    const offReq = makeMockReq('POST', { horizonDays: 30 });
    const offRes = makeMockRes();
    expect(
      await handleFrontierEvalRoutes(offReq, offRes.res, '/api/intelligent-routing/frontier-evals')
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.FRONTIER_LONGITUDINAL_EVAL = '1';
    const onReq = makeMockReq('POST', {
      horizonDays: 30,
      personas: ['burned_out_founder', 'recovering_athlete'],
    });
    const onRes = makeMockRes();
    expect(
      await handleFrontierEvalRoutes(onReq, onRes.res, '/api/intelligent-routing/frontier-evals')
    ).toBe(true);
    expect(onRes.status()).toBe(200);
    const parsed = JSON.parse(onRes.body()) as {
      success: boolean;
      summary: { personas: unknown[]; aggregate: { overallWinRate: number } };
    };
    expect(parsed.success).toBe(true);
    expect(parsed.summary.personas).toHaveLength(2);
    expect(parsed.summary.aggregate.overallWinRate).toBe(1);

    const nullReq = makeMockReq('POST', null);
    const nullRes = makeMockRes();
    expect(
      await handleFrontierEvalRoutes(
        nullReq,
        nullRes.res,
        '/api/intelligent-routing/frontier-evals'
      )
    ).toBe(true);
    expect(nullRes.status()).toBe(400);
  });
});
