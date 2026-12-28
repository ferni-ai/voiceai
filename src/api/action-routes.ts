/**
 * Action Routes - API for Autonomous Action Approval/Rejection
 *
 * Handles the approval workflow for actions Ferni wants to take on behalf of users.
 * Part of the AGI-like capability - users can approve/reject proposed actions.
 *
 * @module api/action-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../utils/safe-logger.js';
import { handleCorsPreflightIfNeeded, parseRequestBody, sendJsonResponse } from './helpers.js';
import { requireAuth, rateLimit } from './auth-middleware.js';
import {
  checkActionPermission,
  getPendingActions,
  resolvePendingAction,
  markActionExecuted,
  getAllTrustProfiles,
  ACTION_TYPES,
  type ActionPreview,
} from '../services/automation/trust-level-system.js';
import { bridgeTrustLevelCheck, isUnifiedActionGateEnabled } from '../services/actions/index.js';
import { getActionTracker } from '../services/action-tracker/index.js';
import {
  isFerniVaultTeeEnabled,
  isSensitiveVaultWorkload,
  routeVaultWorkload,
} from '../security/confidential-tee/index.js';

const log = createLogger({ module: 'ActionRoutes' });

const ACTIONS_PREFIX = '/api/actions';

async function maybeGateActionCheck(
  res: ServerResponse,
  userId: string,
  actionType: string,
  preview: ActionPreview
): Promise<boolean> {
  if (!isUnifiedActionGateEnabled()) return false;
  const gateCheck = await bridgeTrustLevelCheck({ userId, actionType, payload: { ...preview } });
  if (!gateCheck.delegated || (!gateCheck.blocked && !gateCheck.requiresApproval)) return false;
  sendJsonResponse(res, gateCheck.blocked ? 403 : 200, {
    allowed: false,
    requiresApproval: !gateCheck.blocked,
    blocked: gateCheck.blocked,
    reasonCode: gateCheck.reasonCode,
    tier: gateCheck.tier,
    actionId: gateCheck.actionId,
    actionHash: gateCheck.actionHash,
  });
  return true;
}

async function maybeHandleVaultStatus(
  res: ServerResponse,
  route: string,
  method: string
): Promise<boolean> {
  if (route !== '/vault-status' || method !== 'GET' || !isFerniVaultTeeEnabled()) return false;
  const probe = await routeVaultWorkload({
    workloadClass: 'private_sensitive',
    payloadDigest: 'vault-readiness-probe',
    standardHandler: async () => ({ ready: false }),
  });
  sendJsonResponse(res, probe.ok ? 200 : 503, {
    success: probe.ok,
    sensitive: isSensitiveVaultWorkload('private_sensitive'),
    decision: probe.decision,
    reasonCode: probe.reasonCode,
    fallbackBlocked: probe.fallbackBlocked,
    receipt: probe.receipt,
  });
  return true;
}

async function handleListActions(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string
): Promise<void> {
  const parsedUrl = new URL(req.url || pathname, 'http://localhost');
  const rawLimit = Number.parseInt(parsedUrl.searchParams.get('limit') || '50', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
  const actions = await getActionTracker().getUserActions(userId, { limit });
  sendJsonResponse(res, 200, { success: true, actions, count: actions.length });
}

function handleActionStream(req: IncomingMessage, res: ServerResponse, userId: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ connected: true })}\n\n`);

  const unsubscribe = getActionTracker().onEvent((event) => {
    if (event.userId !== userId) return;
    const eventName =
      event.type === 'action_created' ||
      event.type === 'action_completed' ||
      event.type === 'action_failed'
        ? event.type
        : 'action_updated';
    const data = {
      type: eventName,
      action: event.action,
      timestamp: event.timestamp.toISOString(),
    };
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 30_000);
  heartbeat.unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}

async function maybeHandleListOrStream(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  route: string,
  method: string,
  userId: string
): Promise<boolean> {
  if ((route === '' || route === '/') && method === 'GET') {
    await handleListActions(req, res, pathname, userId);
    return true;
  }
  if (route === '/stream' && method === 'GET') {
    handleActionStream(req, res, userId);
    return true;
  }
  return false;
}

/**
 * Check if a pathname is an action route
 */
function isActionRoute(pathname: string): boolean {
  return pathname.startsWith(ACTIONS_PREFIX);
}

/**
 * Handle action API routes
 */
export async function handleActionRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!isActionRoute(pathname)) {
    return false;
  }

  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  const method = req.method || 'GET';
  const route = pathname.replace(ACTIONS_PREFIX, '');

  // Apply rate limiting
  if (rateLimit(req, res, { maxRequests: 100, windowMs: 60000, keyPrefix: 'actions' })) {
    return true;
  }

  // Require authentication
  const auth = await requireAuth(req, res, { allowDevMode: true });
  if (!auth) {
    return true;
  }

  const { userId } = auth;

  try {
    if (await maybeHandleListOrStream(req, res, pathname, route, method, userId)) return true;

    // ========================================================================
    // GET /api/actions/pending
    // Get all pending actions for the user
    // ========================================================================
    if (route === '/pending' && method === 'GET') {
      const actions = await getPendingActions(userId);

      sendJsonResponse(res, 200, {
        success: true,
        actions,
        count: actions.length,
      });
      return true;
    }

    // ========================================================================
    // GET /api/actions/trust-profiles
    // Get user's trust profiles for all action types
    // ========================================================================
    if (route === '/trust-profiles' && method === 'GET') {
      const profiles = await getAllTrustProfiles(userId);

      sendJsonResponse(res, 200, {
        success: true,
        profiles,
        actionTypes: Object.keys(ACTION_TYPES),
      });
      return true;
    }

    // ========================================================================
    // POST /api/actions/approve
    // Approve a pending action
    // ========================================================================
    if (route === '/approve' && method === 'POST') {
      const body = await parseRequestBody(req);
      const { actionId } = body as { actionId: string };

      if (!actionId) {
        sendJsonResponse(res, 400, { success: false, error: 'actionId required' });
        return true;
      }

      const result = await resolvePendingAction(userId, actionId, true);

      if (!result) {
        sendJsonResponse(res, 404, { success: false, error: 'Action not found' });
        return true;
      }

      log.info({ userId, actionId }, 'Action approved');

      sendJsonResponse(res, 200, {
        success: true,
        action: result,
        message: 'Action approved and will be executed',
      });
      return true;
    }

    // ========================================================================
    // POST /api/actions/reject
    // Reject a pending action
    // ========================================================================
    if (route === '/reject' && method === 'POST') {
      const body = await parseRequestBody(req);
      const { actionId } = body as { actionId: string };

      if (!actionId) {
        sendJsonResponse(res, 400, { success: false, error: 'actionId required' });
        return true;
      }

      const result = await resolvePendingAction(userId, actionId, false);

      if (!result) {
        sendJsonResponse(res, 404, { success: false, error: 'Action not found' });
        return true;
      }

      log.info({ userId, actionId }, 'Action rejected');

      sendJsonResponse(res, 200, {
        success: true,
        action: result,
        message: 'Action rejected',
      });
      return true;
    }

    // ========================================================================
    // POST /api/actions/check
    // Check if an action can be executed (for LLM to call before taking action)
    // ========================================================================
    if (route === '/check' && method === 'POST') {
      const body = await parseRequestBody(req);
      const { actionType, preview } = body as {
        actionType: string;
        preview: ActionPreview;
      };

      if (!actionType || !preview) {
        sendJsonResponse(res, 400, {
          success: false,
          error: 'actionType and preview required',
        });
        return true;
      }

      if (await maybeGateActionCheck(res, userId, actionType, preview)) return true;

      const result = await checkActionPermission(userId, actionType, preview);

      log.info(
        {
          userId,
          actionType,
          requiresApproval: result.requiresApproval,
        },
        'Action permission checked'
      );

      sendJsonResponse(res, 200, result);
      return true;
    }

    // ========================================================================
    // POST /api/actions/execute
    // Mark an action as executed (after actual execution)
    // ========================================================================
    if (route === '/execute' && method === 'POST') {
      const body = await parseRequestBody(req);
      const { actionId } = body as { actionId: string };

      if (!actionId) {
        sendJsonResponse(res, 400, { success: false, error: 'actionId required' });
        return true;
      }

      await markActionExecuted(userId, actionId);

      log.info({ userId, actionId }, 'Action marked as executed');

      sendJsonResponse(res, 200, {
        success: true,
        message: 'Action marked as executed',
      });
      return true;
    }

    // ========================================================================
    // GET /api/actions/types
    // Get all available action types
    // ========================================================================
    if (route === '/types' && method === 'GET') {
      sendJsonResponse(res, 200, {
        success: true,
        actionTypes: ACTION_TYPES,
      });
      return true;
    }

    if (await maybeHandleVaultStatus(res, route, method)) return true;

    // Route not matched
    return false;
  } catch (error) {
    log.error({ error: String(error), route }, 'Action route error');
    sendJsonResponse(res, 500, {
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    });
    return true;
  }
}
