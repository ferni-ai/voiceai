/**
 * BigQuery-backed Speech Metrics route handlers with honest unavailable fallbacks.
 *
 * @module api/speech-metrics-bq-handlers
 */
import {
  getAllPersonaMetrics,
  getDashboardDataWithAlerts,
  getGlobalMetricsSnapshot,
  getPersonaMetrics,
} from '../agents/integrations/speech-metrics-integration.js';
import { readSpeechMetricsFromBq } from '../services/analytics/bq-admin-speech-readers.js';

type SendJson = (statusCode: number, data: unknown) => void;

export async function handleSpeechDashboard(sendJson: SendJson): Promise<boolean> {
  const data = getDashboardDataWithAlerts();
  const hasLocal =
    data.activeSessions.length > 0 ||
    data.global.metrics.usage.totalSessionsCreated > 0 ||
    data.global.metrics.latency.sampleCount > 0;
  if (hasLocal) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: { timestamp: Date.now(), ...data },
    });
    return true;
  }

  const bq = await readSpeechMetricsFromBq(24);
  if (bq) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: {
        timestamp: Date.now(),
        ...data,
        global: {
          ...data.global,
          metrics: {
            ...data.global.metrics,
            latency: {
              ...data.global.metrics.latency,
              avgAnalysisLatencyMs: bq.avgResponseLatencyMs,
              p50LatencyMs: bq.p50LatencyMs,
              p95LatencyMs: bq.p90LatencyMs,
              sampleCount: bq.totalTurns,
            },
            usage: {
              ...data.global.metrics.usage,
              totalSessionsCreated: bq.totalSessions,
              avgSessionDurationSec: bq.avgDurationSec,
              maxSessionDurationSec: bq.maxDurationSec,
            },
          },
        },
        personaMetrics: bq.personas,
        bigquery: bq,
      },
    });
    return true;
  }

  sendJson(200, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    data: { timestamp: Date.now(), ...data },
  });
  return true;
}

export async function handleSpeechGlobal(sendJson: SendJson): Promise<boolean> {
  const snapshot = getGlobalMetricsSnapshot();
  const hasLocal =
    snapshot.metrics.usage.totalSessionsCreated > 0 || snapshot.metrics.latency.sampleCount > 0;
  if (hasLocal) {
    sendJson(200, { success: true, hasRealData: true, dataSource: 'memory', data: snapshot });
    return true;
  }

  const bq = await readSpeechMetricsFromBq(24);
  if (bq) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: {
        ...snapshot,
        metrics: {
          ...snapshot.metrics,
          latency: {
            ...snapshot.metrics.latency,
            avgAnalysisLatencyMs: bq.avgResponseLatencyMs,
            p50LatencyMs: bq.p50LatencyMs,
            p95LatencyMs: bq.p90LatencyMs,
            sampleCount: bq.totalTurns,
          },
          usage: {
            ...snapshot.metrics.usage,
            totalSessionsCreated: bq.totalSessions,
            avgSessionDurationSec: bq.avgDurationSec,
            maxSessionDurationSec: bq.maxDurationSec,
          },
        },
      },
    });
    return true;
  }

  sendJson(200, { success: true, hasRealData: false, dataSource: 'unavailable', data: snapshot });
  return true;
}

export async function handleSpeechPersonas(sendJson: SendJson): Promise<boolean> {
  const personas = getAllPersonaMetrics();
  if (personas.length > 0) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: {
        count: personas.length,
        personas: personas.map((p) => ({
          ...p,
          avgBackchannelAccuracy: Math.round(p.avgBackchannelAccuracy * 100),
          avgTurnPredictionAccuracy: Math.round(p.avgTurnPredictionAccuracy * 100),
          avgEmotionConfidence: Math.round(p.avgEmotionConfidence * 100),
          avgResponseLatencyMs: Math.round(p.avgResponseLatencyMs),
          avgSessionDurationSec: Math.round(p.avgSessionDurationSec),
        })),
      },
    });
    return true;
  }

  const bq = await readSpeechMetricsFromBq(24);
  if (bq && bq.personas.length > 0) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      data: { count: bq.personas.length, personas: bq.personas },
    });
    return true;
  }

  sendJson(200, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    data: { count: 0, personas: [] },
  });
  return true;
}

export async function handleSpeechPersonaById(
  sendJson: SendJson,
  personaId: string
): Promise<boolean> {
  const metrics = getPersonaMetrics(personaId);
  if (metrics) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      data: {
        ...metrics,
        avgBackchannelAccuracy: Math.round(metrics.avgBackchannelAccuracy * 100),
        avgTurnPredictionAccuracy: Math.round(metrics.avgTurnPredictionAccuracy * 100),
        avgEmotionConfidence: Math.round(metrics.avgEmotionConfidence * 100),
        avgResponseLatencyMs: Math.round(metrics.avgResponseLatencyMs),
        avgSessionDurationSec: Math.round(metrics.avgSessionDurationSec),
      },
    });
    return true;
  }

  const bq = await readSpeechMetricsFromBq(24);
  const bqPersona = bq?.personas.find((p) => p.personaId === personaId);
  if (bqPersona) {
    sendJson(200, { success: true, hasRealData: true, dataSource: 'bigquery', data: bqPersona });
    return true;
  }

  sendJson(404, {
    success: false,
    hasRealData: false,
    dataSource: 'unavailable',
    error: `No metrics found for persona: ${personaId}`,
  });
  return true;
}

export async function handleSpeechHealth(sendJson: SendJson): Promise<boolean> {
  const { global, alerts } = getDashboardDataWithAlerts();
  const criticalAlerts = alerts.filter((a) => a.severity === 'critical');
  const hasLocal =
    global.metrics.usage.totalSessionsCreated > 0 || global.metrics.latency.sampleCount > 0;
  if (hasLocal) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'memory',
      status: criticalAlerts.length > 0 ? 'degraded' : 'healthy',
      uptimeSec: global.uptimeSec,
      activeSessions: global.metrics.usage.activeSessionCount,
      alertCount: alerts.length,
      criticalCount: criticalAlerts.length,
    });
    return true;
  }

  const bq = await readSpeechMetricsFromBq(24);
  if (bq) {
    sendJson(200, {
      success: true,
      hasRealData: true,
      dataSource: 'bigquery',
      status: 'healthy',
      uptimeSec: global.uptimeSec,
      activeSessions: 0,
      totalSessions: bq.totalSessions,
      totalTurns: bq.totalTurns,
      alertCount: alerts.length,
      criticalCount: criticalAlerts.length,
    });
    return true;
  }

  sendJson(200, {
    success: true,
    hasRealData: false,
    dataSource: 'unavailable',
    status: 'unavailable',
    uptimeSec: global.uptimeSec,
    activeSessions: 0,
    alertCount: alerts.length,
    criticalCount: criticalAlerts.length,
  });
  return true;
}
