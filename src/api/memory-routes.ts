/**
 * Memory API Routes
 *
 * Endpoints for the Superhuman Memory system:
 * - Memory feedback (learning engine)
 * - Memory metrics (observability)
 * - Memory health check
 *
 * @module api/memory-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { getFirestoreVectorStore } from '../memory/firestore-vector-store/index.js';
import { getDeepExtractionWorker } from '../memory/dynamic/deep-extraction-worker.js';
import { getUnifiedMemoryService } from '../services/unified-memory-service.js';
import { getFirestoreDb } from '../utils/firestore-utils.js';
import { createLogger } from '../utils/safe-logger.js';
import { resolveActingUser } from './acting-user.js';
import { requireAuth } from './auth-middleware.js';
import {
  handleCorsPreflightIfNeeded,
  parseBody,
  sendError,
  sendJSON,
  sendJSONCached,
} from './helpers.js';
import { verifySchedulerRequest } from './scheduled-jobs/scheduler-auth.js';

const log = createLogger({ module: 'MemoryRoutes' });
const DEFAULT_MAINTENANCE_BATCH_LIMIT = 50;
const MAX_MAINTENANCE_BATCH_LIMIT = 200;

interface MemoryFeedbackInput {
  memoryId: string;
  userId: string;
  action: 'helpful' | 'not_helpful' | 'dismiss';
  sessionId?: string;
  personaId?: string;
  timestamp?: string;
}

interface MaintenanceInput {
  userId?: string;
  dryRun?: boolean;
  maxUsers?: number;
}

interface MemoryMetricsResponse {
  learningMetrics: {
    totalFeedbackEvents: number;
    helpfulCount: number;
    notHelpfulCount: number;
    helpfulRate: number;
  };
  surfacingMetrics: {
    totalSurfaced: number;
    avgConfidence: number;
    timingBreakdown: { immediate: number; nextPause: number; sessionEnd: number };
  };
  graphMetrics: {
    totalLinks: number;
    linksByType: Record<string, number>;
    avgLinksPerMemory: number;
  };
  healthStatus: 'healthy' | 'degraded' | 'unhealthy';
  lastUpdated: string;
}

export async function handleMemoryRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith('/api/memory')) return false;
  if (handleCorsPreflightIfNeeded(req, res)) return true;

  try {
    if (pathname === '/api/memory/feedback' && req.method === 'POST') {
      return await handleFeedback(req, res);
    }
    if (pathname === '/api/memory/metrics' && req.method === 'GET') {
      return await handleMetrics(req, res);
    }
    if (pathname.startsWith('/api/memory/metrics/') && req.method === 'GET') {
      const userId = pathname.split('/')[4];
      if (userId) return await handleUserMetrics(req, res, userId);
    }
    if (pathname === '/api/memory/health' && req.method === 'GET') {
      return await handleHealthCheck(req, res);
    }
    if (pathname === '/api/memory/maintenance' && req.method === 'POST') {
      return await handleMaintenanceTrigger(req, res);
    }
    sendError(res, 'Not found', 404);
    return true;
  } catch (error) {
    log.error({ error: String(error), pathname }, 'Memory route error');
    sendError(res, 'Internal server error', 500);
    return true;
  }
}

/**
 * POST /api/memory/feedback
 * Records user feedback on a surfaced memory
 */
async function handleFeedback(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const body = await parseBody<MemoryFeedbackInput>(req);

  if (!body || !body.memoryId || !body.action) {
    sendError(res, 'Missing required fields: memoryId, action', 400);
    return true;
  }

  // Feedback reinforces the user's memories, so it is the verified caller's;
  // a body naming anyone else is refused (acting-user.ts). The old sync
  // optionalAuth never verified Firebase tokens, so body.userId always won.
  const userId = await resolveActingUser(req, res, body.userId);
  if (!userId) return true;

  try {
    const unifiedMemory = getUnifiedMemoryService();

    // Record feedback in the learning engine
    // Note: timestamp is added internally by the service
    unifiedMemory.recordFeedback({
      memoryId: body.memoryId,
      userId,
      action:
        body.action === 'helpful'
          ? 'surfaced'
          : body.action === 'not_helpful'
            ? 'dismissed'
            : 'ignored',
      context: {
        emotionalState: undefined,
        conversationPhase: undefined,
        personaId: body.personaId,
      },
    });

    // If feedback was positive, reinforce the memory
    if (body.action === 'helpful') {
      await unifiedMemory.reinforceMemory(userId, body.memoryId, 1.2);
    }

    log.debug({ userId, memoryId: body.memoryId, action: body.action }, 'Memory feedback recorded');

    sendJSON(res, { success: true });
    return true;
  } catch (error) {
    log.error(
      { error: String(error), userId, memoryId: body.memoryId },
      'Feedback recording failed'
    );
    sendError(res, 'Failed to record feedback', 500);
    return true;
  }
}

async function handleMetrics(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const auth = await requireAuth(req, res);
  if (!auth) return true;

  try {
    sendJSONCached(res, await collectRealMemoryMetrics(), 300);
    return true;
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to get memory metrics');
    sendError(res, 'Failed to get metrics', 500);
    return true;
  }
}

async function collectRealMemoryMetrics(): Promise<MemoryMetricsResponse> {
  const metrics: MemoryMetricsResponse = {
    learningMetrics: {
      totalFeedbackEvents: 0,
      helpfulCount: 0,
      notHelpfulCount: 0,
      helpfulRate: 0,
    },
    surfacingMetrics: {
      totalSurfaced: 0,
      avgConfidence: 0,
      timingBreakdown: { immediate: 0, nextPause: 0, sessionEnd: 0 },
    },
    graphMetrics: { totalLinks: 0, linksByType: {}, avgLinksPerMemory: 0 },
    healthStatus: 'healthy',
    lastUpdated: new Date().toISOString(),
  };

  const db = getFirestoreDb();
  const vectorStore = getFirestoreVectorStore();

  if (vectorStore) {
    try {
      const vectorStats = await vectorStore.getStats();
      metrics.surfacingMetrics.totalSurfaced = vectorStats.documentCount;
      const categories = vectorStats.byCategory ?? {};
      metrics.surfacingMetrics.timingBreakdown.immediate = categories['immediate'] || 0;
      metrics.surfacingMetrics.timingBreakdown.nextPause = categories['deferred'] || 0;
      metrics.surfacingMetrics.timingBreakdown.sessionEnd = categories['background'] || 0;
    } catch (error) {
      log.warn({ error: String(error) }, 'Failed to get vector store stats');
    }
  }

  try {
    const workerStats = getDeepExtractionWorker().getStats();
    const totalExtracted = workerStats.totalEntitiesExtracted + workerStats.totalFactsExtracted;
    metrics.graphMetrics.totalLinks = totalExtracted;
    metrics.graphMetrics.linksByType = {
      entities: workerStats.totalEntitiesExtracted,
      facts: workerStats.totalFactsExtracted,
    };
    if (workerStats.completedJobs > 0) {
      metrics.graphMetrics.avgLinksPerMemory = totalExtracted / workerStats.completedJobs;
    }
  } catch (error) {
    log.warn({ error: String(error) }, 'Failed to get deep extraction stats');
  }

  if (db) {
    try {
      const usersSnapshot = await db.collection('bogle_users').limit(100).get();
      let totalEvents = 0;
      let helpfulCount = 0;
      let notHelpfulCount = 0;
      let totalConfidence = 0;

      for (const userDoc of usersSnapshot.docs) {
        const eventsSnapshot = await userDoc.ref
          .collection('surfacing_events')
          .orderBy('surfacedAt', 'desc')
          .limit(50)
          .get();
        for (const eventDoc of eventsSnapshot.docs) {
          const event = eventDoc.data();
          totalEvents++;
          if (event.reaction === 'engaged' || event.reaction === 'grateful') helpfulCount++;
          else if (event.reaction === 'ignored' || event.reaction === 'negative') notHelpfulCount++;
          if (typeof event.confidence === 'number') totalConfidence += event.confidence;
        }
      }

      metrics.learningMetrics.totalFeedbackEvents = totalEvents;
      metrics.learningMetrics.helpfulCount = helpfulCount;
      metrics.learningMetrics.notHelpfulCount = notHelpfulCount;
      metrics.learningMetrics.helpfulRate = totalEvents > 0 ? helpfulCount / totalEvents : 0;
      metrics.surfacingMetrics.avgConfidence = totalEvents > 0 ? totalConfidence / totalEvents : 0;
    } catch (error) {
      log.warn({ error: String(error) }, 'Failed to query surfacing events');
    }
  }

  const hasVectorData = metrics.surfacingMetrics.totalSurfaced > 0;
  const hasExtractionData = metrics.graphMetrics.totalLinks > 0;
  const hasGoodHelpfulRate = metrics.learningMetrics.helpfulRate >= 0.5;
  metrics.healthStatus =
    hasVectorData && hasExtractionData
      ? hasGoodHelpfulRate
        ? 'healthy'
        : 'degraded'
      : hasVectorData || hasExtractionData
        ? 'degraded'
        : 'unhealthy';
  return metrics;
}

async function handleUserMetrics(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<boolean> {
  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (auth.userId !== userId && !auth.isAdmin) {
    sendError(res, 'Forbidden', 403);
    return true;
  }

  try {
    const health = await getUnifiedMemoryService().getHealth(userId);
    sendJSON(res, {
      userId,
      memoryCount: health.totalMemories,
      recentMemoryCount: health.recentMemories,
      strongMemoryCount: health.strongMemories,
      emotionalMemoryCount: health.emotionalMemories,
      commitmentCount: health.commitments,
      timestamp: new Date().toISOString(),
    });
    return true;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to get user memory metrics');
    sendError(res, 'Failed to get user metrics', 500);
    return true;
  }
}

async function handleHealthCheck(_req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const components: Record<string, 'up' | 'down' | 'degraded'> = {
    unifiedMemoryService: 'down',
    vectorStore: 'down',
    deepExtractionWorker: 'down',
    firestore: 'down',
  };

  try {
    if (getUnifiedMemoryService()) components.unifiedMemoryService = 'up';

    const vectorStore = getFirestoreVectorStore();
    if (vectorStore) {
      try {
        const stats = await vectorStore.getStats();
        components.vectorStore = stats.usingFallback ? 'degraded' : 'up';
      } catch {
        components.vectorStore = 'down';
      }
    }

    try {
      components.deepExtractionWorker = getDeepExtractionWorker().isRunning() ? 'up' : 'down';
    } catch {
      components.deepExtractionWorker = 'down';
    }

    const db = getFirestoreDb();
    if (db) {
      try {
        await db.collection('bogle_users').limit(1).get();
        components.firestore = 'up';
      } catch {
        components.firestore = 'down';
      }
    }

    const statuses = Object.values(components);
    const status = statuses.every((s) => s === 'up')
      ? 'healthy'
      : statuses.some((s) => s === 'down')
        ? 'unhealthy'
        : 'degraded';

    sendJSON(res, { status, components, timestamp: new Date().toISOString() });
    return true;
  } catch (error) {
    log.error({ error: String(error) }, 'Memory health check failed');
    sendJSON(res, {
      status: 'unhealthy',
      components,
      error: 'Health check failed',
      timestamp: new Date().toISOString(),
    });
    return true;
  }
}

/**
 * POST /api/memory/maintenance
 * Triggers memory maintenance for a single user (admin) or across users (Cloud Scheduler OIDC / admin).
 */
async function handleMaintenanceTrigger(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const schedulerAuth = await verifySchedulerRequest(req, '/api/memory/maintenance');
  if (!schedulerAuth.ok) {
    const auth = await requireAuth(req, res);
    if (!auth) return true;
    if (!auth.isAdmin) {
      sendError(res, 'Admin access required', 403);
      return true;
    }
  }

  const body = (await parseBody<MaintenanceInput>(req)) ?? {};
  const dryRun = body.dryRun === true;
  const unifiedMemory = getUnifiedMemoryService();

  if (typeof body.userId === 'string' && body.userId.trim()) {
    const userId = body.userId.trim();
    if (dryRun) {
      sendJSON(res, { success: true, mode: 'single', dryRun: true, userId });
      return true;
    }
    try {
      const result = await unifiedMemory.runMaintenance(userId);
      log.info({ userId, result }, 'Memory maintenance triggered');
      sendJSON(res, { success: true, userId, result });
    } catch (error) {
      log.error({ error: String(error), userId }, 'Memory maintenance failed');
      sendError(res, 'Maintenance failed', 500);
    }
    return true;
  }

  return runBatchMaintenance(
    res,
    unifiedMemory,
    dryRun,
    body.maxUsers,
    schedulerAuth.ok ? schedulerAuth.caller : 'admin'
  );
}

async function runBatchMaintenance(
  res: ServerResponse,
  unifiedMemory: ReturnType<typeof getUnifiedMemoryService>,
  dryRun: boolean,
  requestedMaxUsers: number | undefined,
  caller: string
): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) {
    sendError(res, 'Firestore unavailable for batch maintenance', 503);
    return true;
  }

  const limit =
    typeof requestedMaxUsers === 'number' && Number.isFinite(requestedMaxUsers)
      ? Math.min(Math.max(Math.floor(requestedMaxUsers), 1), MAX_MAINTENANCE_BATCH_LIMIT)
      : DEFAULT_MAINTENANCE_BATCH_LIMIT;

  try {
    const usersSnap = await db.collection('bogle_users').limit(limit).get();
    if (dryRun) {
      sendJSON(res, {
        success: true,
        mode: 'batch',
        dryRun: true,
        usersFound: usersSnap.docs.length,
        usersProcessed: 0,
        usersFailed: 0,
      });
      return true;
    }

    let usersProcessed = 0;
    let usersFailed = 0;
    let memoriesDecayed = 0;
    let memoriesArchived = 0;
    let graphLinks = 0;

    for (const userDoc of usersSnap.docs) {
      try {
        const result = await unifiedMemory.runMaintenance(userDoc.id);
        usersProcessed++;
        memoriesDecayed += result.decay?.memoriesDecayed ?? 0;
        memoriesArchived += result.decay?.memoriesArchived ?? 0;
        graphLinks += result.graphLinks ?? 0;
      } catch (error) {
        usersFailed++;
        log.error({ error: String(error), userId: userDoc.id }, 'Batch user maintenance failed');
      }
    }

    const allFailed = usersSnap.docs.length > 0 && usersProcessed === 0;
    log.info(
      { caller, usersFound: usersSnap.docs.length, usersProcessed, usersFailed },
      'Batch memory maintenance completed'
    );
    sendJSON(
      res,
      {
        success: usersFailed === 0,
        mode: 'batch',
        dryRun: false,
        usersFound: usersSnap.docs.length,
        usersProcessed,
        usersFailed,
        totals: { memoriesDecayed, memoriesArchived, graphLinks },
      },
      allFailed ? 500 : 200
    );
    return true;
  } catch (error) {
    log.error({ error: String(error) }, 'Batch memory maintenance failed');
    sendError(res, 'Maintenance failed', 500);
    return true;
  }
}

export default { handleMemoryRoutes };
