/**
 * HTTP routes for opt-in iOS PushKit VoIP coaching ring tokens & triggers (`IOS_VOIP_CALLKIT_RING`).
 *
 * - POST   /api/push/voip-tokens  Authenticated user registers/updates their PushKit VoIP token.
 * - DELETE /api/push/voip-tokens  Authenticated user unregisters their PushKit VoIP token.
 * - POST   /api/push/voip-ring    Admin-only trigger for scheduled/dogfood incoming coaching ring.
 *
 * @module servers/api/routes/voip-ring
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { rateLimit, requireAdmin, requireAuth } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isSharedPlaceholderId } from '../../../utils/synthetic-user.js';
import {
  isVoipCallkitRingOn,
  parseVoipTokenRegistration,
  registerVoipToken,
  sendVoipCoachingRing,
  unregisterVoipToken,
} from '../../../services/voip-ring-push.js';

const log = createLogger({ module: 'VoipRingRoutes' });

async function readJsonBody<T>(req: IncomingMessage, res: ServerResponse): Promise<T | null> {
  try {
    return (await parseBody(req)) as T;
  } catch {
    sendError(res, 'Invalid JSON body', 400);
    return null;
  }
}

async function handleVoipTokenRoute(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const auth = await requireAuth(req, res);
  if (!auth) return;
  if (rateLimit(req, res, { maxRequests: 30, windowMs: 60_000, keyPrefix: 'push-voip-tokens' })) {
    return;
  }

  const body = await readJsonBody<Record<string, unknown>>(req, res);
  if (!body) return;

  if (req.method === 'POST') {
    if (!isVoipCallkitRingOn()) {
      sendError(res, 'VoIP coaching rings are not enabled', 404);
      return;
    }
    const parsed = parseVoipTokenRegistration(body);
    if (!parsed.ok) {
      sendError(res, parsed.error, 400);
      return;
    }
    try {
      const saved = await registerVoipToken(auth.userId, parsed.registration);
      sendJSON(res, { success: saved });
    } catch (err) {
      log.error({ error: String(err), userId: auth.userId }, 'Failed to register VoIP token');
      sendError(res, 'Failed to register VoIP token', 500);
    }
    return;
  }

  const token = typeof body.token === 'string' ? body.token : '';
  if (!token) {
    sendError(res, 'token is required', 400);
    return;
  }
  try {
    const removed = await unregisterVoipToken(auth.userId, token);
    sendJSON(res, { success: true, removed });
  } catch (err) {
    log.error({ error: String(err), userId: auth.userId }, 'Failed to unregister VoIP token');
    sendError(res, 'Failed to unregister VoIP token', 500);
  }
}

async function handleVoipRingTrigger(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const auth = await requireAdmin(req, res);
  if (!auth) return;
  if (rateLimit(req, res, { maxRequests: 10, windowMs: 60_000, keyPrefix: 'push-voip-ring' })) {
    return;
  }
  const body = await readJsonBody<{
    userId?: unknown;
    callerName?: unknown;
    personaId?: unknown;
    focusActive?: unknown;
    inQuietHours?: unknown;
  }>(req, res);
  if (!body) return;
  if (typeof body.userId !== 'string' || !body.userId || isSharedPlaceholderId(body.userId)) {
    sendError(res, 'userId is required', 400);
    return;
  }
  const result = await sendVoipCoachingRing(body.userId, {
    callerName: typeof body.callerName === 'string' ? body.callerName : undefined,
    personaId: typeof body.personaId === 'string' ? body.personaId : undefined,
    focusActive: typeof body.focusActive === 'boolean' ? body.focusActive : undefined,
    inQuietHours: body.inQuietHours === true ? true : undefined,
  });
  sendJSON(res, { success: result.sent > 0, sent: result.sent, reason: result.reason });
}

export async function handleVoipRingRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/push/voip-tokens' && (req.method === 'POST' || req.method === 'DELETE')) {
    await handleVoipTokenRoute(req, res);
    return true;
  }
  if (pathname === '/api/push/voip-ring' && req.method === 'POST') {
    await handleVoipRingTrigger(req, res);
    return true;
  }
  return false;
}
