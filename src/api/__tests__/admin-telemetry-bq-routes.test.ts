/**
 * Process-isolated Admin Telemetry Routes Tests
 *
 * Verifies dashboard-metrics, diagnostics, performance, speech-metrics, and
 * human-listening return `hasRealData: true, dataSource: 'bigquery'` when BQ
 * returns rows and `hasRealData: false, dataSource: 'unavailable'` when absent.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const bqMocks = vi.hoisted(() => ({
  readDashboardSummaryFromBq: vi.fn(),
  readRecentHandoffEventsFromBq: vi.fn(),
  readVoiceDashboardFromBq: vi.fn(),
  readSpeechMetricsFromBq: vi.fn(),
  readHumanListeningFromBq: vi.fn(),
  readHandoffSummaryFromBq: vi.fn(),
}));

vi.mock('../../services/analytics/bq-admin-call-readers.js', () => ({
  readDashboardSummaryFromBq: bqMocks.readDashboardSummaryFromBq,
  readRecentHandoffEventsFromBq: bqMocks.readRecentHandoffEventsFromBq,
  readVoiceDashboardFromBq: bqMocks.readVoiceDashboardFromBq,
}));
vi.mock('../../services/analytics/bq-admin-speech-readers.js', () => ({
  readSpeechMetricsFromBq: bqMocks.readSpeechMetricsFromBq,
  readHumanListeningFromBq: bqMocks.readHumanListeningFromBq,
}));
vi.mock('../../services/analytics/bq-admin-reader.js', () => ({
  readHandoffSummaryFromBq: bqMocks.readHandoffSummaryFromBq,
}));
vi.mock('../auth-middleware.js', () => ({
  rateLimit: () => false,
  requireAdmin: async () => ({ userId: 'admin-1', isAdmin: true }),
  requireAuth: async () => ({ userId: 'admin-1', isAdmin: true }),
}));

function makeRes() {
  let status = 0;
  let body = '';
  const res = {
    setHeader: () => undefined,
    writeHead: (code: number) => {
      status = code;
    },
    end: (chunk?: string) => {
      if (chunk) body += chunk;
    },
  } as unknown as ServerResponse;
  return { res, get: () => ({ status, json: JSON.parse(body || '{}') as Record<string, any> }) };
}

describe('Process-isolated admin telemetry routes (BQ backed + honest unavailable)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of Object.values(bqMocks)) fn.mockResolvedValue(null);
  });

  it('dashboard-metrics-routes returns bigquery when rows exist and unavailable when absent', async () => {
    const { handleDashboardMetricsRoutes } = await import('../dashboard-metrics-routes.js');
    const req = { method: 'GET', headers: {} } as IncomingMessage;

    const rEmpty = makeRes();
    await handleDashboardMetricsRoutes(req, rEmpty.res, '/api/metrics/summary');
    expect(rEmpty.get().json).toMatchObject({ hasRealData: false, dataSource: 'unavailable' });

    bqMocks.readDashboardSummaryFromBq.mockResolvedValueOnce({
      totalSessions: 42,
      avgLatencyMs: 580,
      errorRate: 0.02,
      recentSessions: [
        { id: 's1', persona: 'ferni', startTime: '2026-12-15', duration: 90, messageCount: 6 },
      ],
      source: 'bigquery',
    });
    const rBq = makeRes();
    await handleDashboardMetricsRoutes(req, rBq.res, '/api/metrics/summary');
    expect(rBq.get().json).toMatchObject({
      hasRealData: true,
      dataSource: 'bigquery',
      data: { totalSessions: 42, avgLatency: 580 },
    });
  });

  it('diagnostics handoff endpoints return bigquery when rows exist and honest unavailable (never fake 100%)', async () => {
    const { handleAdminDiagnosticsRoutes } = await import('../v1/admin/diagnostics.js');
    const req = { method: 'GET', headers: {} } as IncomingMessage;

    const rUnavail = makeRes();
    await handleAdminDiagnosticsRoutes(
      req,
      rUnavail.res,
      '/api/v1/admin/diagnostics/handoff/metrics',
      new URL('http://x/api/v1/admin/diagnostics/handoff/metrics')
    );
    expect(rUnavail.get().json).toMatchObject({
      hasRealData: false,
      dataSource: 'unavailable',
      successRate: null,
    });

    bqMocks.readRecentHandoffEventsFromBq.mockResolvedValueOnce({
      events: [
        {
          id: 'bq-1',
          sessionHash: 'sh1',
          persona: 'maya',
          handoffs: 2,
          durationMs: 120000,
          endReason: 'normal',
          timestamp: '2026-12-15',
        },
      ],
      totalHandoffs: 2,
      callsWithHandoffs: 1,
      source: 'bigquery',
    });
    const rRecent = makeRes();
    await handleAdminDiagnosticsRoutes(
      req,
      rRecent.res,
      '/api/v1/admin/diagnostics/handoff/recent',
      new URL('http://x/api/v1/admin/diagnostics/handoff/recent')
    );
    expect(rRecent.get().json).toMatchObject({
      hasRealData: true,
      dataSource: 'bigquery',
      totalHandoffs: 2,
    });
  });

  it('performance-routes voice-dashboard returns bigquery when rows exist and unavailable when absent', async () => {
    const { handlePerformanceRoutes } = await import('../performance-routes.js');
    const req = { method: 'GET', headers: {} } as IncomingMessage;
    const url = new URL('http://x/api/performance/voice-dashboard');

    const rEmpty = makeRes();
    await handlePerformanceRoutes(req, rEmpty.res, '/api/performance/voice-dashboard', url);
    expect(rEmpty.get().json).toMatchObject({
      hasRealData: false,
      dataSource: 'unavailable',
      summary: { avgTurnMs: null, toolSuccessRate: null },
    });

    bqMocks.readVoiceDashboardFromBq.mockResolvedValueOnce({
      totalCalls: 10,
      totalTurns: 80,
      avgTurnMs: 615,
      p50TurnMs: 590,
      p90TurnMs: 1050,
      avgFirstResponseMs: 500,
      slowTurnPercentage: 5,
      avgSttMs: 150,
      avgLlmFirstTokenMs: 250,
      avgTtsFirstAudioMs: 120,
      toolCallsTotal: 14,
      turnsWithTools: 11,
      totalInterruptions: 2,
      totalHandoffs: 1,
      avgQualityScore: 0.94,
      source: 'bigquery',
    });
    const rBq = makeRes();
    await handlePerformanceRoutes(req, rBq.res, '/api/performance/voice-dashboard', url);
    expect(rBq.get().json).toMatchObject({
      hasRealData: true,
      dataSource: 'bigquery',
      summary: { avgTurnMs: 615, toolCallsTotal: 14 },
    });
  });

  it('speech-metrics-routes returns bigquery when rows exist and honest unavailable status when absent', async () => {
    const { handleSpeechMetricsRoutes } = await import('../speech-metrics-routes.js');
    const req = { method: 'GET', headers: {} } as IncomingMessage;

    const rEmpty = makeRes();
    await handleSpeechMetricsRoutes(req, rEmpty.res, '/api/speech-metrics/health');
    expect(rEmpty.get().json).toMatchObject({
      hasRealData: false,
      dataSource: 'unavailable',
      status: 'unavailable',
    });

    bqMocks.readSpeechMetricsFromBq.mockResolvedValueOnce({
      totalSessions: 12,
      totalTurns: 90,
      avgDurationSec: 210,
      maxDurationSec: 450,
      avgResponseLatencyMs: 600,
      p50LatencyMs: 580,
      p90LatencyMs: 1010,
      totalInterruptions: 3,
      interruptionRate: 0.0333,
      avgQualityScore: 0.9,
      personas: [
        {
          personaId: 'ferni',
          sessionCount: 12,
          totalTurns: 90,
          avgResponseLatencyMs: 600,
          avgSessionDurationSec: 210,
          interruptionCount: 3,
          avgQualityScore: 0.9,
        },
      ],
      source: 'bigquery',
    });
    const rBq = makeRes();
    await handleSpeechMetricsRoutes(req, rBq.res, '/api/speech-metrics/health');
    expect(rBq.get().json).toMatchObject({
      hasRealData: true,
      dataSource: 'bigquery',
      status: 'healthy',
      totalSessions: 12,
    });
  });

  it('human-listening signals returns bigquery signals when rows exist and unavailable when absent', async () => {
    const { handleHumanListeningRoutes } = await import('../v1/admin/human-listening.js');
    const req = { method: 'GET', headers: {} } as IncomingMessage;
    const url = new URL('http://x/api/v1/admin/human-listening/signals');

    const rEmpty = makeRes();
    await handleHumanListeningRoutes(req, rEmpty.res, '/api/v1/admin/human-listening/signals', url);
    expect(rEmpty.get().json).toMatchObject({
      signals: [],
      hasRealData: false,
      dataSource: 'unavailable',
    });

    bqMocks.readHumanListeningFromBq.mockResolvedValueOnce({
      windowHours: 24,
      totalSessions: 5,
      totalTurns: 40,
      interruptionCount: 4,
      interruptionRate: 0.1,
      bargeInTurns: 3,
      pauseHoldTurns: 6,
      avgPauseHoldMs: 350,
      avgEouDelayMs: 280,
      avgQualityScore: 0.92,
      signals: [
        {
          sessionId: 'sh_1',
          timestamp: '2026-12-15T00:00:00Z',
          signalType: 'interruption',
          severity: 'medium',
          details: '2 interruptions across 10 turns',
          persona: 'ferni',
          interruptions: 2,
          turns: 10,
        },
      ],
      source: 'bigquery',
    });
    const rBq = makeRes();
    await handleHumanListeningRoutes(req, rBq.res, '/api/v1/admin/human-listening/signals', url);
    expect(rBq.get().json).toMatchObject({
      hasRealData: true,
      dataSource: 'bigquery',
    });
    expect(rBq.get().json.signals).toHaveLength(1);
  });
});
