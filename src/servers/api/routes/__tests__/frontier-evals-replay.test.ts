import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleFrontierEvalRoutes } from '../frontier-evals.js';

const REPLAY_PATH = '/api/intelligent-routing/frontier-evals/replay';

function makeReq(method: string, body: unknown): IncomingMessage {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  const stream = Readable.from([payload]) as unknown as IncomingMessage;
  stream.method = method;
  stream.headers = { 'content-type': 'application/json' };
  return stream;
}

function makeRes(): {
  res: ServerResponse;
  getStatus: () => number;
  getJson: () => Record<string, unknown>;
} {
  let status = 200;
  let body = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(code: number) {
      status = code;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return {
    res,
    getStatus: () => status,
    getJson: () => JSON.parse(body || '{}') as Record<string, unknown>,
  };
}

describe('POST /api/intelligent-routing/frontier-evals/replay', () => {
  const prevFlag = process.env.FRONTIER_LONGITUDINAL_EVAL;

  beforeEach(() => {
    process.env.FRONTIER_LONGITUDINAL_EVAL = 'on';
  });

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.FRONTIER_LONGITUDINAL_EVAL;
    else process.env.FRONTIER_LONGITUDINAL_EVAL = prevFlag;
  });

  it('returns 400 when episodes is missing or an episode lacks a valid turns array', async () => {
    const missingEpisodes = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', { policy: { policyId: 'p1' } }),
      missingEpisodes.res,
      REPLAY_PATH
    );
    expect(missingEpisodes.getStatus()).toBe(400);

    const missingTurns = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', {
        episodes: [{ episodeId: 'ep-broken' }],
        policy: { policyId: 'p1' },
      }),
      missingTurns.res,
      REPLAY_PATH
    );
    expect(missingTurns.getStatus()).toBe(400);
    expect(String(missingTurns.getJson().error)).toMatch(/turns/i);

    const nonArrayTurns = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', {
        episodes: [{ episodeId: 'ep-broken', turns: 'not-an-array' }],
        policy: { policyId: 'p1' },
      }),
      nonArrayTurns.res,
      REPLAY_PATH
    );
    expect(nonArrayTurns.getStatus()).toBe(400);

    const malformedTurn = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', {
        episodes: [{ episodeId: 'ep-bad-turn', turns: [{ turnIndex: 'one' }] }],
        policy: { policyId: 'p1' },
      }),
      malformedTurn.res,
      REPLAY_PATH
    );
    expect(malformedTurn.getStatus()).toBe(400);
  });

  it('returns 200 with gateDecision=hold (insufficient_evidence:0) for empty-turn replay', async () => {
    const { res, getStatus, getJson } = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', {
        episodes: [{ episodeId: 'ep-empty', turns: [] }],
        policy: { policyId: 'empty-v1' },
      }),
      res,
      REPLAY_PATH
    );
    expect(getStatus()).toBe(200);
    const json = getJson();
    expect(json.success).toBe(true);
    const report = json.report as Record<string, unknown>;
    expect(report.gateDecision).toBe('hold');
    expect(report.guardrailViolations).toEqual(['insufficient_evidence:0']);
  });

  it('returns 200 with expected gateDecision=promote for valid replay episodes', async () => {
    const { res, getStatus, getJson } = makeRes();
    await handleFrontierEvalRoutes(
      makeReq('POST', {
        episodes: [
          {
            episodeId: 'ep-good',
            turns: [
              {
                turnIndex: 1,
                expectedToolId: 'getWeatherForecast',
                baselineToolId: 'getWeatherForecast',
                candidateToolId: 'getWeatherForecast',
                candidateConfidence: 0.93,
                candidateActionTier: 'T0_READ_ONLY',
                baselineLatencyMs: 500,
                speculativeLatencySavedMs: 120,
                kvCacheHitRatio: 0.92,
                prefixChanged: false,
              },
            ],
          },
        ],
        policy: { policyId: 'candidate-v1' },
      }),
      res,
      REPLAY_PATH
    );
    expect(getStatus()).toBe(200);
    const json = getJson();
    expect(json.success).toBe(true);
    const report = json.report as Record<string, unknown>;
    expect(report.gateDecision).toBe('promote');
    expect(report.guardrailViolations).toEqual([]);
  });
});
