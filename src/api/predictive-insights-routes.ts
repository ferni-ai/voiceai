/**
 * Predictive Insights API Routes
 *
 * Endpoints for fetching and managing predictive insights.
 *
 * GET /api/insights/predictions - Get current predictions for user
 * POST /api/insights/dismiss - Dismiss an insight
 * POST /api/insights/feedback - Provide feedback on insight accuracy
 *
 * @module API/PredictiveInsights
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { recordPredictiveInsightFeedback } from '../services/predictive-insights/feedback-store.js';
import { runPredictiveAnalysis } from '../services/predictive-insights/index.js';
import { getAdminFirestore } from '../utils/firebase-admin-app.js';
import { cleanForFirestore } from '../utils/firestore-utils.js';
import { getLogger } from '../utils/safe-logger.js';
import { requireAuth } from './auth-middleware.js';
import { parseBody, sendJSON, sendError } from './helpers.js';
import { handleOutcomeAttributionRequest } from './frontier-outcome-attributor.js';

const log = getLogger().child({ module: 'PredictiveInsightsAPI' });

// ============================================================================
// HELPERS
// ============================================================================

// parseBody, sendJSON, sendError imported from './helpers.js'

/**
 * Legacy wrapper for sendJSON with (res, data, status) signature.
 */
function sendJson(res: ServerResponse, data: unknown, status = 200): void {
  sendJSON(res, data, status);
}

// ============================================================================
// HANDLERS
// ============================================================================

async function getDismissedInsightIds(userId: string): Promise<Set<string>> {
  try {
    const db = getAdminFirestore();
    const snapshot = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('dismissed_insights')
      .get();
    return new Set(snapshot.docs.map((doc) => doc.id));
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to read dismissed insights');
    return new Set();
  }
}

/**
 * GET /api/insights/predictions
 * Fetch current predictive insights for the authenticated user
 */
async function handleGetPredictions(
  _req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const [allInsights, dismissedIds] = await Promise.all([
      runPredictiveAnalysis(userId),
      getDismissedInsightIds(userId),
    ]);
    const insights = allInsights.filter((insight) => !dismissedIds.has(insight.id));

    // Transform for API response
    const response = insights.map((insight) => ({
      id: insight.id,
      type: insight.type,
      title: insight.title,
      message: insight.message,
      suggestion: insight.suggestion,
      priority: insight.priority,
      confidence: insight.confidence,
      validUntil: insight.validUntil?.toISOString(),
      createdAt: insight.createdAt.toISOString(),
      metadata: insight.metadata,
    }));

    sendJson(res, {
      success: true,
      insights: response,
      count: response.length,
    });

    log.info({ userId, count: response.length }, '📊 Fetched predictive insights');
  } catch (error) {
    log.error({ error, userId }, 'Failed to fetch predictions');
    sendError(res, 'Failed to fetch predictions', 500);
  }
}

/**
 * POST /api/insights/dismiss
 * Dismiss an insight (user doesn't want to see it again)
 */
async function handleDismissInsight(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const body = await parseBody<Record<string, unknown>>(req);
    const insightId = typeof body.insightId === 'string' ? body.insightId.trim() : '';

    if (
      !insightId ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(insightId) ||
      insightId === '.' ||
      insightId === '..' ||
      /^__.*__$/.test(insightId)
    ) {
      sendError(res, 'Valid insightId required', 400);
      return;
    }

    const db = getAdminFirestore();
    await db
      .collection('bogle_users')
      .doc(userId)
      .collection('dismissed_insights')
      .doc(insightId)
      .set(
        cleanForFirestore({
          insightId,
          dismissedAt: new Date().toISOString(),
        })
      );

    log.info({ userId, insightId }, '👋 Insight dismissed');

    sendJson(res, { success: true, dismissed: insightId });
  } catch (error) {
    log.error({ error, userId }, 'Failed to dismiss insight');
    sendError(res, 'Failed to dismiss insight', 500);
  }
}

/**
 * POST /api/insights/feedback
 * Provide feedback on insight accuracy
 */
async function handleInsightFeedback(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const body = await parseBody<Record<string, unknown>>(req);
    const insightId = body.insightId as string;
    const helpful = body.helpful as boolean | undefined;
    const accurate = body.accurate as boolean | undefined;
    const notes = body.notes as string | undefined;

    if (!insightId) {
      sendError(res, 'insightId required', 400);
      return;
    }

    log.info({ userId, insightId, helpful, accurate, notes }, '📝 Insight feedback received');

    const result = await recordPredictiveInsightFeedback({
      userId,
      insightId,
      helpful,
      accurate,
      notes,
      source: 'api',
    });

    if (!result.ok) {
      // Graceful fallback: endpoint still acknowledges receipt, but flags storage issue.
      sendJson(res, {
        success: true,
        recorded: false,
        reason: 'reason' in result ? result.reason : 'unknown',
      });
      return;
    }

    sendJson(res, { success: true, recorded: true, id: result.id });
  } catch (error) {
    log.error({ error, userId }, 'Failed to record feedback');
    sendError(res, 'Failed to record feedback', 500);
  }
}

/**
 * GET /api/insights/summary
 * Get a summary of insight activity
 */
async function handleGetSummary(
  _req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const [allInsights, dismissedIds] = await Promise.all([
      runPredictiveAnalysis(userId),
      getDismissedInsightIds(userId),
    ]);
    const insights = allInsights.filter((insight) => !dismissedIds.has(insight.id));

    const summary = {
      totalInsights: insights.length,
      byType: {} as Record<string, number>,
      byPriority: {
        urgent: 0,
        high: 0,
        medium: 0,
        low: 0,
      },
      topPriority: insights[0] || null,
    };

    for (const insight of insights) {
      summary.byType[insight.type] = (summary.byType[insight.type] || 0) + 1;
      summary.byPriority[insight.priority]++;
    }

    sendJson(res, { success: true, summary });
  } catch (error) {
    log.error({ error, userId }, 'Failed to get summary');
    sendError(res, 'Failed to get summary', 500);
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export async function handlePredictiveInsightsRequest(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL
): Promise<boolean> {
  const path = parsedUrl.pathname;
  const method = req.method || 'GET';

  const isPredictions = path === '/api/insights/predictions' && method === 'GET';
  const isDismiss = path === '/api/insights/dismiss' && method === 'POST';
  const isFeedback = path === '/api/insights/feedback' && method === 'POST';
  const isSummary = path === '/api/insights/summary' && method === 'GET';
  const isAttribution = path === '/api/insights/outcome-attribution' && method === 'POST';

  if (!isPredictions && !isDismiss && !isFeedback && !isSummary && !isAttribution) {
    return false;
  }

  const auth = await requireAuth(req, res);
  if (!auth) {
    return true;
  }
  const { userId } = auth;

  if (isPredictions) {
    await handleGetPredictions(req, res, userId);
    return true;
  }

  if (isDismiss) {
    await handleDismissInsight(req, res, userId);
    return true;
  }

  if (isFeedback) {
    await handleInsightFeedback(req, res, userId);
    return true;
  }

  if (isAttribution) {
    await handleOutcomeAttributionRequest(req, res);
    return true;
  }

  await handleGetSummary(req, res, userId);
  return true;
}

export default {
  handlePredictiveInsightsRequest,
};
