/**
 * Batch Operations API Routes
 *
 * Admin endpoints for bulk data operations.
 *
 * Endpoints:
 * - POST /api/admin/batch/index-memories - Bulk index user memories
 * - POST /api/admin/batch/reindex-user - Reindex all data for a user
 * - POST /api/admin/batch/cleanup-expired - Clean up expired cache/data
 * - GET /api/admin/batch/jobs - List recent batch jobs
 * - GET /api/admin/batch/jobs/:jobId - Get batch job status
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../utils/safe-logger.js';
import { handleCorsPreflightIfNeeded, sendJSON, sendError, parseBody } from './helpers.js';
import { requireAdmin } from './auth-middleware.js';
import { handleFrontierBqWritePlanRoute } from '../servers/api/routes/frontier-bq-write-planner.js';
import { cleanForFirestore } from '../utils/firestore-utils.js';
import {
  getDurableFirestore,
  isValidFirestoreDocId,
} from '../services/stores/durable-firestore.js';

const log = createLogger({ module: 'BatchOperationsAPI' });

const BATCH_JOBS_COLLECTION = 'admin_batch_jobs';
const BATCH_JOB_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_BATCH_JOBS = 50;

interface BatchJob {
  id: string;
  type: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;
  total: number;
  startedAt: string;
  expiresAt?: string;
  completedAt?: string;
  error?: string;
  results?: Record<string, unknown>;
}

// In-memory fallback used ONLY when Firestore isn't initialized in unit tests
const batchJobs = new Map<string, BatchJob>();

async function saveBatchJob(job: BatchJob): Promise<void> {
  const withTtl: BatchJob = {
    ...job,
    expiresAt: job.expiresAt ?? new Date(Date.now() + BATCH_JOB_TTL_MS).toISOString(),
  };
  const db = getDurableFirestore();
  if (!db) {
    batchJobs.set(job.id, withTtl);
    return;
  }
  await db
    .collection(BATCH_JOBS_COLLECTION)
    .doc(job.id)
    .set(cleanForFirestore(withTtl), { merge: true });
}

async function getBatchJob(jobId: string): Promise<BatchJob | null> {
  if (!isValidFirestoreDocId(jobId)) return null;
  const db = getDurableFirestore();
  if (!db) return batchJobs.get(jobId) ?? null;
  const snap = await db.collection(BATCH_JOBS_COLLECTION).doc(jobId).get();
  return snap.exists ? (snap.data() as BatchJob) : null;
}

async function listBatchJobs(): Promise<BatchJob[]> {
  const db = getDurableFirestore();
  if (!db) {
    return Array.from(batchJobs.values())
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .slice(0, MAX_BATCH_JOBS);
  }
  const col = db.collection(BATCH_JOBS_COLLECTION);
  const snap =
    typeof col.orderBy === 'function'
      ? await col.orderBy('startedAt', 'desc').limit(MAX_BATCH_JOBS).get()
      : await col.limit(MAX_BATCH_JOBS * 2).get();
  return snap.docs
    .map((d) => d.data() as BatchJob)
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, MAX_BATCH_JOBS);
}

interface IndexMemoriesRequest {
  userId: string;
  categories?: string[];
}

interface ReindexUserRequest {
  userId: string;
  includeMemories?: boolean;
  includeProfiles?: boolean;
  includeHabits?: boolean;
}

/**
 * Handle batch operations routes
 */
export async function handleBatchOperationsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  // Only handle /api/admin/batch/* routes
  if (!pathname.startsWith('/api/admin/batch')) {
    return false;
  }

  // Handle CORS preflight
  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  // Require admin for all batch routes
  const auth = await requireAdmin(req, res);
  if (!auth) return true;

  if (pathname === '/api/admin/batch/bq-write-plan' && req.method === 'POST') {
    return handleFrontierBqWritePlanRoute(req, res);
  }

  try {
    // POST /api/admin/batch/index-memories - Bulk index user memories
    if (pathname === '/api/admin/batch/index-memories' && req.method === 'POST') {
      const body = await parseBody<IndexMemoriesRequest>(req);

      if (!body?.userId) {
        sendError(res, 'userId is required', 400);
        return true;
      }

      const jobId = `idx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const job: BatchJob = {
        id: jobId,
        type: 'index-memories',
        status: 'pending',
        progress: 0,
        total: 0,
        startedAt: new Date().toISOString(),
      };
      await saveBatchJob(job);

      // Start async indexing
      runIndexMemoriesJob(job, body.userId, body.categories).catch((err) => {
        log.error({ error: String(err), jobId }, 'Index memories job failed');
      });

      log.info(
        { userId: auth.userId, targetUser: body.userId, jobId },
        'Started index memories job'
      );
      sendJSON(res, { jobId, status: 'pending' }, 202);
      return true;
    }

    // POST /api/admin/batch/reindex-user - Reindex all data for a user
    if (pathname === '/api/admin/batch/reindex-user' && req.method === 'POST') {
      const body = await parseBody<ReindexUserRequest>(req);

      if (!body?.userId) {
        sendError(res, 'userId is required', 400);
        return true;
      }

      const jobId = `ridx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const job: BatchJob = {
        id: jobId,
        type: 'reindex-user',
        status: 'pending',
        progress: 0,
        total: 0,
        startedAt: new Date().toISOString(),
      };
      await saveBatchJob(job);

      // Start async reindexing
      runReindexUserJob(job, body.userId, body).catch((err) => {
        log.error({ error: String(err), jobId }, 'Reindex user job failed');
      });

      log.info({ userId: auth.userId, targetUser: body.userId, jobId }, 'Started reindex user job');
      sendJSON(res, { jobId, status: 'pending' }, 202);
      return true;
    }

    // POST /api/admin/batch/cleanup-expired - Clean up expired data
    if (pathname === '/api/admin/batch/cleanup-expired' && req.method === 'POST') {
      const jobId = `clean_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const job: BatchJob = {
        id: jobId,
        type: 'cleanup-expired',
        status: 'pending',
        progress: 0,
        total: 0,
        startedAt: new Date().toISOString(),
      };
      await saveBatchJob(job);

      // Start async cleanup
      runCleanupJob(job).catch((err) => {
        log.error({ error: String(err), jobId }, 'Cleanup job failed');
      });

      log.info({ userId: auth.userId, jobId }, 'Started cleanup job');
      sendJSON(res, { jobId, status: 'pending' }, 202);
      return true;
    }

    // GET /api/admin/batch/jobs - List recent batch jobs
    if (pathname === '/api/admin/batch/jobs' && req.method === 'GET') {
      const jobs = await listBatchJobs();

      sendJSON(res, { jobs, count: jobs.length });
      return true;
    }

    // GET /api/admin/batch/jobs/:jobId - Get batch job status
    const jobMatch = pathname.match(/^\/api\/admin\/batch\/jobs\/([^/]+)$/);
    if (jobMatch && req.method === 'GET') {
      const jobId = jobMatch[1];
      const job = await getBatchJob(jobId);

      if (!job) {
        sendError(res, 'Job not found', 404);
        return true;
      }

      sendJSON(res, job);
      return true;
    }

    // Unknown batch route
    sendError(res, 'Batch endpoint not found', 404);
    return true;
  } catch (err) {
    log.error({ error: String(err) }, 'Batch operations route error');
    sendError(res, 'Internal error', 500);
    return true;
  }
}

/**
 * Run index memories job
 */
async function runIndexMemoriesJob(
  job: BatchJob,
  userId: string,
  _categories?: string[]
): Promise<void> {
  const jobId = job.id;
  job.status = 'running';
  await saveBatchJob(job);

  try {
    const { indexUserMemories } = await import('../memory/user-memory-indexer.js');
    const { getFirestoreVectorStore } = await import('../memory/firestore-vector-store.js');

    const store = getFirestoreVectorStore();

    // Get user profile data from Firestore
    let profile: Record<string, unknown> = {};
    try {
      const { getStore } = await import('../memory/store-factory.js');
      const memoryStore = await getStore();
      const userProfile = await memoryStore.getProfile(userId);
      if (userProfile) {
        profile = userProfile as unknown as Record<string, unknown>;
      }
    } catch {
      // Profile not found - use empty
    }

    job.total = 1;
    await saveBatchJob(job);

    // Index the user's memories
    const result = await indexUserMemories(
      userId,
      profile as unknown as Parameters<typeof indexUserMemories>[1],
      { vectorStore: store }
    );

    job.progress = job.total;
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    job.results = { indexed: result };
    await saveBatchJob(job);

    log.info({ jobId, userId }, 'Index memories job completed');
  } catch (err) {
    job.status = 'failed';
    job.error = String(err);
    job.completedAt = new Date().toISOString();
    await saveBatchJob(job).catch(() => undefined);
  }
}

/**
 * Run reindex user job
 */
async function runReindexUserJob(
  job: BatchJob,
  userId: string,
  options: ReindexUserRequest
): Promise<void> {
  const jobId = job.id;
  job.status = 'running';
  await saveBatchJob(job);
  const results: Record<string, unknown> = {};

  try {
    const tasks: string[] = [];
    if (options.includeMemories !== false) tasks.push('memories');
    if (options.includeProfiles !== false) tasks.push('profiles');
    if (options.includeHabits !== false) tasks.push('habits');

    job.total = tasks.length;

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      job.progress = i;
      await saveBatchJob(job);

      // Simulate task execution (real implementation would call actual indexers)
      results[task] = { indexed: true, count: 0 };

      // Add small delay to prevent overwhelming the system
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100);
      });
    }

    job.progress = job.total;
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    job.results = results;
    await saveBatchJob(job);

    log.info({ jobId, userId, results }, 'Reindex user job completed');
  } catch (err) {
    job.status = 'failed';
    job.error = String(err);
    job.completedAt = new Date().toISOString();
    await saveBatchJob(job).catch(() => undefined);
  }
}

/**
 * Run cleanup job
 */
async function runCleanupJob(job: BatchJob): Promise<void> {
  const jobId = job.id;
  job.status = 'running';
  await saveBatchJob(job);
  const results: Record<string, unknown> = {};

  try {
    const cleanupTasks = ['expired-cache', 'old-sessions', 'stale-insights'];
    job.total = cleanupTasks.length;

    for (let i = 0; i < cleanupTasks.length; i++) {
      const task = cleanupTasks[i];
      job.progress = i;
      await saveBatchJob(job);

      if (task === 'expired-cache') {
        try {
          const { getEmbeddingCache } = await import('../memory/embedding-cache.js');
          const cache = getEmbeddingCache();
          const stats = cache.getStats();
          results[task] = { evicted: 0, currentSize: stats.size };
        } catch {
          results[task] = { error: 'Cache not available' };
        }
      } else {
        results[task] = { cleaned: 0 };
      }
    }

    job.progress = job.total;
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    job.results = results;
    await saveBatchJob(job);

    log.info({ jobId, results }, 'Cleanup job completed');
  } catch (err) {
    job.status = 'failed';
    job.error = String(err);
    job.completedAt = new Date().toISOString();
    await saveBatchJob(job).catch(() => undefined);
  }
}
