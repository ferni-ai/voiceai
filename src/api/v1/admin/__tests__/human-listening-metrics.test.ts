/**
 * The Human Listening metrics route reports a measurement only when this server
 * holds listening events (#4069). An empty store answers measured:false with its
 * reason, and an average with no reading in the window is null, never the old
 * 0.35 / 0.78 stand-ins or a zero.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readHumanListeningFromBq = vi.fn(async () => null);
vi.mock('../../../../services/analytics/bq-admin-speech-readers.js', () => ({
  readHumanListeningFromBq,
}));

type Route = typeof import('../human-listening.js');
let route: Route;

beforeEach(async () => {
  vi.resetModules();
  readHumanListeningFromBq.mockReset();
  readHumanListeningFromBq.mockResolvedValue(null);
  route = await import('../human-listening.js');
});

async function getMetrics(): Promise<Record<string, unknown>> {
  let status = 0;
  let body = '';
  const res = {
    setHeader: () => undefined,
    writeHead: (code: number) => {
      status = code;
    },
    end: (text: string) => {
      body = text;
    },
  } as unknown as ServerResponse;
  const req = { method: 'GET' } as IncomingMessage;
  const path = '/api/v1/admin/human-listening/metrics';
  await route.handleHumanListeningRoutes(req, res, path, new URL(`http://x${path}`));
  expect(status).toBe(200);
  return JSON.parse(body) as Record<string, unknown>;
}

describe('GET /api/v1/admin/human-listening/metrics', () => {
  it('with no event on this server and BQ unavailable: measured false, dataSource unavailable', async () => {
    expect(await getMetrics()).toEqual({
      measured: false,
      hasRealData: false,
      dataSource: 'unavailable',
      reason:
        'no listening signal has reached this server since it started; the voice agent does not send them yet',
    });
  });

  it('with no local events but BigQuery rows: measured true with dataSource bigquery', async () => {
    readHumanListeningFromBq.mockResolvedValueOnce({
      windowHours: 24,
      totalSessions: 12,
      totalTurns: 96,
      interruptionCount: 8,
      interruptionRate: 0.0833,
      bargeInTurns: 6,
      pauseHoldTurns: 10,
      avgPauseHoldMs: 420,
      avgEouDelayMs: 310,
      avgQualityScore: 0.91,
      signals: [],
      source: 'bigquery',
    } as never);
    expect(await getMetrics()).toMatchObject({
      measured: true,
      hasRealData: true,
      dataSource: 'bigquery',
      totalSessions: 12,
      interruptionCount: 8,
      bargeInTurns: 6,
      pauseHoldTurns: 10,
    });
  });

  it('with events: measured over 24 h, counted by type', async () => {
    route.recordListeningEvent({
      sessionId: 'a',
      signalType: 'hedging',
      severity: 'low',
      details: '',
    });
    route.recordListeningEvent({
      sessionId: 'b',
      signalType: 'distress',
      severity: 'high',
      details: '',
    });
    route.recordListeningEvent({
      sessionId: 'b',
      signalType: 'cognitive_load',
      severity: 'medium',
      details: '',
    });
    const metrics = await getMetrics();
    expect(metrics).toMatchObject({
      measured: true,
      windowHours: 24,
      totalSessions: 2,
      distressDetections: 1,
      hedgingDetections: 1,
      avgCognitiveLoad: 0.6,
      avgEngagement: 1,
    });
  });

  it('with no cognitive-load reading: the average is null, not a default', async () => {
    route.recordListeningEvent({
      sessionId: 'a',
      signalType: 'hedging',
      severity: 'low',
      details: '',
    });
    const metrics = await getMetrics();
    expect(metrics.measured).toBe(true);
    expect(metrics.avgCognitiveLoad).toBeNull();
  });

  it('with events, but none in the last 24 h: measured zeros and null averages', async () => {
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now - 25 * 60 * 60 * 1000);
    route.recordListeningEvent({
      sessionId: 'a',
      signalType: 'disengagement',
      severity: 'low',
      details: '',
    });
    spy.mockReturnValue(now);
    const metrics = await getMetrics();
    spy.mockRestore();
    expect(metrics).toMatchObject({
      measured: true,
      totalSessions: 0,
      avgEngagement: null,
      avgCognitiveLoad: null,
    });
  });
});
