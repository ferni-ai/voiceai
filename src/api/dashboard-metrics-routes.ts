/**
 * Dashboard Metrics API Routes
 *
 * Provides /api/metrics/* and /api/cognitive/* endpoints for HTML dashboards.
 * These were previously served by health-server.ts in the voice agent,
 * but need to be available from ui-server for production dashboards.
 *
 * In production: Returns cached/aggregated data from the system
 * When agent connected: Proxies to actual agent health endpoints
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { readDashboardSummaryFromBq } from '../services/analytics/bq-admin-call-readers.js';
import { createLogger } from '../utils/safe-logger.js';
import { rateLimit, requireAdmin } from './auth-middleware.js';
import { handleFrontierOtelCorrelatorRoute } from '../servers/api/routes/frontier-otel-correlator.js';
import { handleCorsPreflightIfNeeded } from './helpers.js';

const log = createLogger({ module: 'DashboardMetricsAPI' });

// Cache for metrics data (updated by agent heartbeats)
interface MetricsCache {
  summary: MetricsSummary | null;
  sessions: SessionData[];
  cognitive: CognitiveState | null;
  lastUpdate: Date | null;
}

interface MetricsSummary {
  uptime: string;
  activeSessions: number;
  totalSessions: number;
  firestoreReads: number;
  firestoreWrites: number;
  errorRate: number;
  avgLatency: number;
}

interface SessionData {
  id: string;
  persona: string;
  startTime: string;
  duration: number;
  messageCount: number;
}

interface CognitiveState {
  currentMode: string;
  modeDescription: string;
  userStyle: string;
  userStyleConfidence: number;
  voiceEmotion: string;
  voiceEmotionConfidence: number;
  responseConfidence: number;
  activeQuirks: string[];
  latencyBudget: number;
  adaptationLevel: string;
}

const metricsCache: MetricsCache = {
  summary: null,
  sessions: [],
  cognitive: null,
  lastUpdate: null,
};

// Empty data for when no agent is connected
// NOTE: No longer returning fake demo data - dashboard should show zeros/empty
function getEmptyMetrics(): MetricsSummary {
  return {
    uptime: '00:00:00',
    activeSessions: 0,
    totalSessions: 0,
    firestoreReads: 0,
    firestoreWrites: 0,
    errorRate: 0,
    avgLatency: 0,
  };
}

function getEmptySessions(): SessionData[] {
  return [];
}

function getEmptyCognitive(): CognitiveState {
  return {
    currentMode: 'unknown',
    modeDescription: 'No active session',
    userStyle: 'unknown',
    userStyleConfidence: 0,
    voiceEmotion: 'unknown',
    voiceEmotionConfidence: 0,
    responseConfidence: 0,
    activeQuirks: [],
    latencyBudget: 0,
    adaptationLevel: 'Not connected',
  };
}

function formatUptime(startTimestamp: number): string {
  const ms = Date.now() - startTimestamp;
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function sendJSON(res: ServerResponse, data: unknown, status = 200): void {
  // CORS headers are set by handleCorsPreflightIfNeeded() in the main handler
  res.writeHead(status, {
    'Content-Type': 'application/json',
  });
  res.end(JSON.stringify(data));
}

/**
 * Update metrics cache (called by agent heartbeats)
 */
export function updateMetricsCache(data: Partial<MetricsCache>): void {
  if (data.summary) metricsCache.summary = data.summary;
  if (data.sessions) metricsCache.sessions = data.sessions;
  if (data.cognitive) metricsCache.cognitive = data.cognitive;
  metricsCache.lastUpdate = new Date();
}

function bqSummaryFrom(
  bq: NonNullable<Awaited<ReturnType<typeof readDashboardSummaryFromBq>>>
): MetricsSummary {
  return {
    uptime: formatUptime(Date.now() - Math.round(process.uptime() * 1000)),
    activeSessions: 0,
    totalSessions: bq.totalSessions,
    firestoreReads: 0,
    firestoreWrites: 0,
    errorRate: bq.errorRate,
    avgLatency: bq.avgLatencyMs,
  };
}

async function sendMetricsSummary(res: ServerResponse): Promise<boolean> {
  if (metricsCache.summary) {
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: metricsCache.summary,
      lastUpdate: metricsCache.lastUpdate?.toISOString() || null,
    });
    return true;
  }
  const bq = await readDashboardSummaryFromBq(24);
  if (bq) {
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: bqSummaryFrom(bq),
      lastUpdate: new Date().toISOString(),
    });
    return true;
  }
  sendJSON(res, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    data: getEmptyMetrics(),
    lastUpdate: null,
  });
  return true;
}

async function sendMetricsSessions(res: ServerResponse): Promise<boolean> {
  if (metricsCache.sessions.length > 0) {
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: metricsCache.sessions,
      count: metricsCache.sessions.length,
    });
    return true;
  }
  const bq = await readDashboardSummaryFromBq(24);
  if (bq && bq.recentSessions.length > 0) {
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: bq.recentSessions,
      count: bq.recentSessions.length,
    });
    return true;
  }
  sendJSON(res, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    data: getEmptySessions(),
    count: 0,
  });
  return true;
}

async function sendFullMetrics(res: ServerResponse): Promise<boolean> {
  if (metricsCache.summary || metricsCache.sessions.length > 0) {
    const summary = metricsCache.summary || getEmptyMetrics();
    const sessions = metricsCache.sessions.length > 0 ? metricsCache.sessions : getEmptySessions();
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: { summary, sessions, sessionCount: sessions.length },
      lastUpdate: metricsCache.lastUpdate?.toISOString() || null,
    });
    return true;
  }
  const bq = await readDashboardSummaryFromBq(24);
  if (bq) {
    sendJSON(res, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: {
        summary: bqSummaryFrom(bq),
        sessions: bq.recentSessions,
        sessionCount: bq.recentSessions.length,
      },
      lastUpdate: new Date().toISOString(),
    });
    return true;
  }
  sendJSON(res, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    data: { summary: getEmptyMetrics(), sessions: getEmptySessions(), sessionCount: 0 },
    lastUpdate: null,
  });
  return true;
}

/**
 * Handle dashboard metrics API routes
 */
export async function handleDashboardMetricsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (handleCorsPreflightIfNeeded(req, res)) return true;
  if (
    req.method !== 'GET' &&
    !(pathname === '/api/metrics/voice-trace-correlate' && req.method === 'POST')
  ) {
    return false;
  }
  if (rateLimit(req, res, { maxRequests: 100, windowMs: 60000, keyPrefix: 'dashboard-metrics' })) {
    return true;
  }
  const auth = await requireAdmin(req, res);
  if (!auth) return true;

  try {
    if (pathname === '/api/metrics/voice-trace-correlate' && req.method === 'POST') {
      await handleFrontierOtelCorrelatorRoute(req, res);
      return true;
    }
    if (pathname === '/api/metrics/summary') return await sendMetricsSummary(res);
    if (pathname === '/api/metrics/sessions') return await sendMetricsSessions(res);
    if (pathname === '/api/metrics') return await sendFullMetrics(res);

    if (pathname === '/api/cognitive' || pathname === '/api/cognitive/state') {
      const hasRealData = !!metricsCache.cognitive;
      sendJSON(res, {
        success: true,
        hasRealData,
        dataSource: hasRealData ? 'memory' : 'unavailable',
        data: metricsCache.cognitive || getEmptyCognitive(),
        timestamp: new Date().toISOString(),
      });
      return true;
    }

    if (pathname === '/api/cognitive/history') {
      const hasRealData = !!metricsCache.cognitive;
      sendJSON(res, {
        success: true,
        hasRealData,
        dataSource: hasRealData ? 'memory' : 'unavailable',
        data: [],
        count: 0,
      });
      return true;
    }

    return false;
  } catch (err) {
    log.error({ error: err }, 'Dashboard metrics API error');
    sendJSON(res, { success: false, error: 'Internal server error' }, 500);
    return true;
  }
}
