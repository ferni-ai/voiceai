/**
 * Speech Metrics API Routes
 *
 * Dashboard endpoints for monitoring speech pipeline performance:
 * - GET /api/speech-metrics/dashboard - Full dashboard data
 * - GET /api/speech-metrics/global - Global metrics snapshot
 * - GET /api/speech-metrics/sessions - Active sessions list
 * - GET /api/speech-metrics/persona/:id - Per-persona metrics
 * - GET /api/speech-metrics/personas - All persona metrics
 *
 * @module SpeechMetricsRoutes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  checkQualityAlerts,
  getAlertHistory,
  getDashboardData,
  getQualityThresholds,
  setQualityThresholds,
} from '../agents/integrations/speech-metrics-integration.js';
import {
  handleSpeechDashboard,
  handleSpeechGlobal,
  handleSpeechHealth,
  handleSpeechPersonaById,
  handleSpeechPersonas,
} from './speech-metrics-bq-handlers.js';
import { getLogger } from '../utils/safe-logger.js';
import { rateLimit, requireAuth } from './auth-middleware.js';
import { handleCorsPreflightIfNeeded } from './helpers.js';
import { handleVoiceQoeCorrelatorRoute } from '../servers/api/routes/frontier-voice-qoe-correlator.js';

const log = getLogger().child({ module: 'SpeechMetricsRoutes' });

type ThresholdKey = keyof ReturnType<typeof getQualityThresholds>;
/** Each threshold's allowed range: accuracies and confidence are ratios, latencies are ms. */
const THRESHOLD_RANGES: Record<ThresholdKey, readonly [number, number]> = {
  turnPredictionAccuracy: [0, 1],
  backchannelAccuracy: [0, 1],
  emotionConfidence: [0, 1],
  responseLatencyMs: [1, 60_000],
  p99LatencyMs: [1, 60_000],
};

/** The thresholds a POST may change, or why it was refused (unknown key, not a number, out of range). */
function parseThresholdUpdate(body: unknown): Partial<Record<ThresholdKey, number>> | string {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return 'Body must be a JSON object of thresholds';
  const update: Partial<Record<ThresholdKey, number>> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!Object.hasOwn(THRESHOLD_RANGES, key)) return `Unknown threshold: ${key.slice(0, 40)}`;
    const [min, max] = THRESHOLD_RANGES[key as ThresholdKey];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
      return `${key} must be a number from ${min} to ${max}`;
    update[key as ThresholdKey] = value;
  }
  if (Object.keys(update).length === 0) return 'No thresholds given';
  return update;
}

// ============================================================================
// HTTP HANDLER (for ui-server.js)
// ============================================================================

/**
 * Handle speech metrics routes (vanilla http server)
 */
export async function handleSpeechMetricsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  // Handle CORS preflight
  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  // Apply rate limiting (generous for dashboard)
  if (rateLimit(req, res, { maxRequests: 200, windowMs: 60000, keyPrefix: 'speech-metrics' })) {
    return true;
  }

  // Pipeline-wide metrics and alert thresholds: admins only (the admin portal is the only caller).
  const auth = await requireAuth(req, res, { allowDevMode: true, requireAdmin: true });
  if (!auth) {
    return true; // 401 already sent
  }

  const method = req.method || 'GET';

  // Helper to send JSON response
  const sendJson = (statusCode: number, data: unknown) => {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(JSON.stringify(data));
  };

  // Helper to read request body
  const readBody = async (): Promise<Record<string, unknown>> => {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk: Buffer | string) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          resolve({});
        }
      });
      req.on('error', reject);
    });
  };

  try {
    // Route: /api/speech-metrics/qoe-correlator (POST)
    if (pathname === '/api/speech-metrics/qoe-correlator') {
      return await handleVoiceQoeCorrelatorRoute(req, res, method);
    }

    // Route: /api/speech-metrics/dashboard (includes alerts)
    if (pathname === '/api/speech-metrics/dashboard') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      return await handleSpeechDashboard(sendJson);
    }

    // Route: /api/speech-metrics/global
    if (pathname === '/api/speech-metrics/global') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      return await handleSpeechGlobal(sendJson);
    }

    // Route: /api/speech-metrics/sessions
    if (pathname === '/api/speech-metrics/sessions') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      const { activeSessions } = getDashboardData();
      sendJson(200, {
        success: true,
        hasRealData: activeSessions.length > 0,
        dataSource: activeSessions.length > 0 ? 'memory' : 'unavailable',
        data: {
          count: activeSessions.length,
          sessions: activeSessions.map((s) => ({
            sessionId: s.sessionId,
            personaId: s.personaId,
            startTime: s.startTime,
            durationSec: Math.round((Date.now() - s.startTime) / 1000),
            turnCount: s.turnCount,
            emotionSamples: s.emotionSamples,
            backchannelCount: s.backchannelCount,
          })),
        },
      });
      return true;
    }

    // Route: /api/speech-metrics/personas
    if (pathname === '/api/speech-metrics/personas') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      return await handleSpeechPersonas(sendJson);
    }

    // Route: /api/speech-metrics/persona/:id
    const personaMatch = pathname.match(/^\/api\/speech-metrics\/persona\/([a-z-]+)$/);
    if (personaMatch) {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      return await handleSpeechPersonaById(sendJson, personaMatch[1]);
    }

    // Route: /api/speech-metrics/health (simple health check)
    if (pathname === '/api/speech-metrics/health') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      return await handleSpeechHealth(sendJson);
    }

    // Route: /api/speech-metrics/alerts (current active alerts)
    if (pathname === '/api/speech-metrics/alerts') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      const alerts = checkQualityAlerts();
      sendJson(200, {
        success: true,
        data: {
          count: alerts.length,
          critical: alerts.filter((a) => a.severity === 'critical').length,
          warning: alerts.filter((a) => a.severity === 'warning').length,
          alerts,
        },
      });
      return true;
    }

    // Route: /api/speech-metrics/alerts/history
    if (pathname === '/api/speech-metrics/alerts/history') {
      if (method !== 'GET') {
        sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET'] });
        return true;
      }
      const history = getAlertHistory(100);
      sendJson(200, {
        success: true,
        data: {
          count: history.length,
          alerts: history,
        },
      });
      return true;
    }

    // Route: /api/speech-metrics/thresholds (GET/POST)
    if (pathname === '/api/speech-metrics/thresholds') {
      if (method === 'GET') {
        const thresholds = getQualityThresholds();
        sendJson(200, {
          success: true,
          data: thresholds,
        });
        return true;
      }

      if (method === 'POST') {
        const update = parseThresholdUpdate(await readBody());
        if (typeof update === 'string') {
          sendJson(400, { error: update });
          return true;
        }
        setQualityThresholds(update);
        const thresholds = getQualityThresholds();
        sendJson(200, {
          success: true,
          message: 'Thresholds updated',
          data: thresholds,
        });
        return true;
      }

      sendJson(405, { error: 'Method not allowed', allowedMethods: ['GET', 'POST'] });
      return true;
    }

    // Unknown route
    return false;
  } catch (error) {
    log.error({ error, pathname }, 'Speech metrics route error');
    sendJson(500, {
      success: false,
      error: 'Internal server error',
    });
    return true;
  }
}
