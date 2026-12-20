/**
 * Landing Optimization API Handler
 *
 * API routes for the landing optimization agent.
 * Provides endpoints for reports, insights, experiments, and automation.
 *
 * @module api/landing-optimization-handler
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../utils/safe-logger.js';
import {
  collectLandingMetrics,
  dailyOptimizationCheck,
  generateOptimizationReport,
  runAutomatedOptimization,
  weeklyOptimizationReport,
  type AgentReport,
  type AutomationConfig,
} from '../services/landing-intelligence/optimization-agent.js';
import { isValidAdminKey } from '../utils/admin-key-auth.js';
import { getAdminFirestore } from '../utils/firebase-admin-app.js';
import { requireAdmin } from './auth-middleware.js';
import { parseBody } from './helpers.js';
import { verifySchedulerRequest } from './scheduled-jobs/scheduler-auth.js';
import {
  createWebExperiment,
  startWebExperiment,
  type WebExperimentVariant,
} from '../services/experiments/index.js';
import { handleFrontierActionGateAuditRoute } from '../servers/api/routes/frontier-action-gate-audit.js';

const log = createLogger({ module: 'LandingOptimizationHandler' });

async function dispatchActionGatePolicyAudit(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  return handleFrontierActionGateAuditRoute(req, res, pathname);
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Authorize a scheduled landing-optimization job.
 * Accepts either an authenticated admin operator (`X-Admin-Key`) or a verified
 * Cloud Scheduler OIDC bearer token. Never trusts spoofable `X-CloudScheduler`.
 */
async function authorizeScheduledJob(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  isAdmin: boolean
): Promise<boolean> {
  if (isAdmin) {
    return true;
  }

  const auth = await verifySchedulerRequest(req, pathname);
  if (!auth.ok) {
    log.warn({ pathname, reason: auth.reason }, 'Landing optimization job request refused');
    sendError(res, 'Unauthorized', 401);
    return false;
  }

  return true;
}

// parseBody imported from './helpers.js'

/**
 * Local sendJSON with CORS headers for landing pages (cross-origin requests)
 */
function sendJSON(res: ServerResponse, data: unknown, statusCode = 200): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(data));
}

function sendError(res: ServerResponse, message: string, statusCode = 500): void {
  sendJSON(res, { error: message }, statusCode);
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export async function handleLandingOptimizationRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  // Only handle /api/landing/optimization/* routes
  if (!pathname.startsWith('/api/landing/optimization')) {
    return false;
  }

  const method = req.method || 'GET';

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return true;
  }

  // Admin auth check with proper security (constant-time ADMIN_KEY/ADMIN_API_KEYS,
  // or Firebase admin Bearer token for all non-scheduler routes).
  const adminKeyHeader = req.headers['x-admin-key'];
  const adminKey = Array.isArray(adminKeyHeader) ? adminKeyHeader[0] : adminKeyHeader;
  const isAdminKey = isValidAdminKey(adminKey);
  const isScheduledJobPath =
    (pathname === '/api/landing/optimization/jobs/daily' ||
      pathname === '/api/landing/optimization/jobs/weekly') &&
    method === 'POST';

  if (!isScheduledJobPath && !isAdminKey) {
    const admin = await requireAdmin(req, res);
    if (!admin) return true;
  }
  const isAdmin = isAdminKey || !isScheduledJobPath;

  try {
    if (await dispatchActionGatePolicyAudit(req, res, pathname)) return true;

    // ============================================================================
    // GET /api/landing/optimization/metrics - Get current metrics
    // ============================================================================
    if (pathname === '/api/landing/optimization/metrics' && method === 'GET') {
      const url = new URL(req.url || '', 'http://localhost');
      const period = (url.searchParams.get('period') || 'week') as 'day' | 'week' | 'month';

      const metrics = await collectLandingMetrics(period);
      sendJSON(res, metrics);
      return true;
    }

    // ============================================================================
    // POST /api/landing/optimization/report - Generate new report
    // ============================================================================
    if (pathname === '/api/landing/optimization/report' && method === 'POST') {
      if (!isAdmin) {
        sendError(res, 'Unauthorized', 401);
        return true;
      }

      const { period } = await parseBody<{ period?: 'day' | 'week' | 'month' }>(req);
      const report = await generateOptimizationReport(period || 'week');
      sendJSON(res, report);
      return true;
    }

    // ============================================================================
    // GET /api/landing/optimization/reports - List recent reports
    // ============================================================================
    if (pathname === '/api/landing/optimization/reports' && method === 'GET') {
      const url = new URL(req.url || '', 'http://localhost');
      const limit = parseInt(url.searchParams.get('limit') || '10', 10);

      const db = getAdminFirestore();
      const reportsRef = db.collection('landing_optimization_reports');
      const reportsQuery = reportsRef.orderBy('generatedAt', 'desc').limit(limit);
      const snapshot = await reportsQuery.get();

      const reports = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

      sendJSON(res, { reports });
      return true;
    }

    // ============================================================================
    // GET /api/landing/optimization/reports/:id - Get specific report
    // ============================================================================
    if (pathname.startsWith('/api/landing/optimization/reports/') && method === 'GET') {
      const reportId = pathname.split('/').pop();
      if (!reportId) {
        sendError(res, 'Report ID required', 400);
        return true;
      }

      const db = getAdminFirestore();
      const reportDoc = await db.collection('landing_optimization_reports').doc(reportId).get();

      if (!reportDoc.exists) {
        sendError(res, 'Report not found', 404);
        return true;
      }

      sendJSON(res, { id: reportDoc.id, ...reportDoc.data() });
      return true;
    }

    // ============================================================================
    // POST /api/landing/optimization/run - Run automated optimization
    // ============================================================================
    if (pathname === '/api/landing/optimization/run' && method === 'POST') {
      if (!isAdmin) {
        sendError(res, 'Unauthorized', 401);
        return true;
      }

      const config = await parseBody<Partial<AutomationConfig>>(req);
      const result = await runAutomatedOptimization({
        autoApproveExperiments: config.autoApproveExperiments ?? false,
        minConfidenceForAction: config.minConfidenceForAction ?? 0.8,
        notifyOnAlerts: config.notifyOnAlerts ?? true,
      });

      sendJSON(res, result);
      return true;
    }

    // ============================================================================
    // GET /api/landing/optimization/insights - Get recent insights
    // ============================================================================
    if (pathname === '/api/landing/optimization/insights' && method === 'GET') {
      const url = new URL(req.url || '', 'http://localhost');
      const persona = url.searchParams.get('persona');
      const type = url.searchParams.get('type');

      const db = getAdminFirestore();
      const reportsRef = db.collection('landing_optimization_reports');
      const latestReport = await reportsRef.orderBy('generatedAt', 'desc').limit(1).get();

      if (latestReport.empty) {
        sendJSON(res, { insights: [] });
        return true;
      }

      const report = latestReport.docs[0].data() as AgentReport;
      let insights = report.insights || [];

      // Filter by persona
      if (persona) {
        insights = insights.filter((i) => i.persona === persona);
      }

      // Filter by type
      if (type) {
        insights = insights.filter((i) => i.type === type);
      }

      sendJSON(res, { insights, reportId: report.id, generatedAt: report.generatedAt });
      return true;
    }

    // ============================================================================
    // GET /api/landing/optimization/experiments - Get suggested experiments
    // ============================================================================
    if (pathname === '/api/landing/optimization/experiments' && method === 'GET') {
      const db = getAdminFirestore();
      const reportsRef = db.collection('landing_optimization_reports');
      const latestReport = await reportsRef.orderBy('generatedAt', 'desc').limit(1).get();

      if (latestReport.empty) {
        sendJSON(res, { experiments: [] });
        return true;
      }

      const report = latestReport.docs[0].data() as AgentReport;
      sendJSON(res, {
        experiments: report.experiments || [],
        reportId: report.id,
        generatedAt: report.generatedAt,
      });
      return true;
    }

    // ============================================================================
    // POST /api/landing/optimization/experiments/:id/approve - Approve experiment
    // ============================================================================
    if (
      pathname.match(/\/api\/landing\/optimization\/experiments\/[^/]+\/approve/) &&
      method === 'POST'
    ) {
      if (!isAdmin) {
        sendError(res, 'Unauthorized', 401);
        return true;
      }

      const experimentId = pathname.split('/')[5];

      try {
        const body = await parseBody<{
          scheduledStart?: string;
          trafficPercentage?: number;
        }>(req);

        // Get the suggested experiment from the latest report
        const db = getAdminFirestore();
        const reportsRef = db.collection('landing_optimization_reports');
        const latestReport = await reportsRef.orderBy('generatedAt', 'desc').limit(1).get();

        if (latestReport.empty) {
          sendError(res, 'No reports found with experiment suggestions', 404);
          return true;
        }

        const report = latestReport.docs[0].data() as AgentReport;
        const suggestedExperiment = report.experiments?.find((e) => e.id === experimentId);

        if (!suggestedExperiment) {
          sendError(res, 'Experiment not found in suggestions', 404);
          return true;
        }

        // Create the actual web experiment
        const variants: WebExperimentVariant[] = [
          {
            id: 'control',
            name: 'Control',
            weight: 50,
          },
          {
            id: 'treatment',
            name: suggestedExperiment.name || 'Treatment',
            weight: 50,
          },
        ];

        const experiment = await createWebExperiment({
          name: suggestedExperiment.name || `Landing Optimization ${experimentId}`,
          description: suggestedExperiment.hypothesis || 'Auto-generated from landing optimization',
          variants,
          primaryGoal: 'conversion_rate',
          minimumSamples: 1000,
        });

        // Start immediately (scheduling would require additional state management)
        if (!body.scheduledStart) {
          await startWebExperiment(experiment.id);
          log.info({ experimentId: experiment.id }, 'Experiment started immediately');
        } else {
          // Store the scheduled start time for manual activation
          log.info(
            {
              experimentId: experiment.id,
              scheduledStart: body.scheduledStart,
            },
            'Experiment created, scheduled for manual activation'
          );
        }

        // Save the approval to Firestore for tracking
        await db
          .collection('approved_experiments')
          .doc(experiment.id)
          .set({
            originalSuggestionId: experimentId,
            reportId: report.id,
            experimentId: experiment.id,
            approvedBy: 'admin',
            approvedAt: new Date(),
            scheduledStart: body.scheduledStart || null,
            status: body.scheduledStart ? 'scheduled' : 'running',
          });

        sendJSON(res, {
          success: true,
          experimentId: experiment.id,
          originalSuggestionId: experimentId,
          status: body.scheduledStart ? 'scheduled' : 'running',
          scheduledStart: body.scheduledStart || null,
          message: body.scheduledStart
            ? `Experiment scheduled for ${body.scheduledStart}`
            : 'Experiment approved and started',
        });
      } catch (error) {
        log.error({ error: String(error), experimentId }, 'Failed to approve experiment');
        sendError(res, 'Failed to approve experiment', 500);
      }
      return true;
    }

    // ============================================================================
    // SCHEDULED JOBS ENDPOINTS (for Cloud Scheduler)
    // ============================================================================

    // Daily check
    if (pathname === '/api/landing/optimization/jobs/daily' && method === 'POST') {
      if (!(await authorizeScheduledJob(req, res, pathname, isAdmin))) {
        return true;
      }

      await dailyOptimizationCheck();
      sendJSON(res, { success: true, job: 'daily' });
      return true;
    }

    // Weekly report
    if (pathname === '/api/landing/optimization/jobs/weekly' && method === 'POST') {
      if (!(await authorizeScheduledJob(req, res, pathname, isAdmin))) {
        return true;
      }

      const report = await weeklyOptimizationReport();
      sendJSON(res, { success: true, job: 'weekly', reportId: report.id });
      return true;
    }

    // Not handled
    return false;
  } catch (error) {
    log.error({ error, pathname }, 'Landing optimization route error');
    sendError(res, error instanceof Error ? error.message : 'Internal server error');
    return true;
  }
}

export default handleLandingOptimizationRoutes;
