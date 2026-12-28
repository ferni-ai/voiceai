/**
 * Owner-authenticated widget read/update/delete handlers.
 *
 * @module api/widget-owner-handlers
 */
import type { IncomingMessage, ServerResponse } from 'http';
import {
  deleteStoredWidget,
  loadStoredWidget,
  saveStoredWidget,
} from '../services/stores/widget-store.js';
import { createLogger } from '../utils/safe-logger.js';
import { requireAuth } from './auth-middleware.js';
import { parseRequestBody, sendError, sendJsonResponse } from './helpers.js';
import type { WidgetConfig } from './widget-routes.js';

const log = createLogger({ module: 'WidgetRoutes' });

export async function handleGetOwnedWidget(
  req: IncomingMessage,
  res: ServerResponse,
  widgetId: string,
  getDailyUsageCount: (id: string) => number
): Promise<boolean> {
  const auth = await requireAuth(req, res);
  if (!auth) return true;

  const config = await loadStoredWidget<WidgetConfig>(widgetId);
  if (!config) {
    sendError(res, 'Widget not found', 404);
    return true;
  }
  if (config.ownerId !== auth.userId) {
    sendError(res, 'Not authorized', 403);
    return true;
  }

  sendJsonResponse(res, 200, {
    widget: config,
    todayUsage: getDailyUsageCount(widgetId),
  });
  return true;
}

export async function handleUpdateWidget(
  req: IncomingMessage,
  res: ServerResponse,
  widgetId: string
): Promise<boolean> {
  const auth = await requireAuth(req, res);
  if (!auth) return true;

  const config = await loadStoredWidget<WidgetConfig>(widgetId);
  if (!config) {
    sendError(res, 'Widget not found', 404);
    return true;
  }
  if (config.ownerId !== auth.userId) {
    sendError(res, 'Not authorized', 403);
    return true;
  }

  const body = await parseRequestBody<{
    displayName?: string;
    personaId?: string;
    allowedDomains?: string[];
    primaryColor?: string;
    position?: 'bottom-right' | 'bottom-left';
    autoGreet?: boolean;
    greetingMessage?: string;
    dailyLimit?: number;
    sessionDurationMinutes?: number;
  }>(req);

  const dailyLimit =
    typeof body?.dailyLimit === 'number' && Number.isFinite(body.dailyLimit)
      ? Math.min(Math.max(1, body.dailyLimit), 1000)
      : undefined;
  const sessionDurationMinutes =
    typeof body?.sessionDurationMinutes === 'number' && Number.isFinite(body.sessionDurationMinutes)
      ? Math.min(Math.max(1, body.sessionDurationMinutes), 60)
      : undefined;

  const updated: WidgetConfig = {
    ...config,
    ...(body?.displayName ? { displayName: body.displayName } : {}),
    ...(body?.personaId ? { personaId: body.personaId } : {}),
    ...(Array.isArray(body?.allowedDomains) && body.allowedDomains.length > 0
      ? { allowedDomains: body.allowedDomains }
      : {}),
    ...(body?.primaryColor !== undefined ? { primaryColor: body.primaryColor } : {}),
    ...(body?.position !== undefined ? { position: body.position } : {}),
    ...(body?.autoGreet !== undefined ? { autoGreet: body.autoGreet } : {}),
    ...(body?.greetingMessage !== undefined ? { greetingMessage: body.greetingMessage } : {}),
    ...(dailyLimit !== undefined ? { dailyLimit } : {}),
    ...(sessionDurationMinutes !== undefined ? { sessionDurationMinutes } : {}),
  };

  await saveStoredWidget(updated);
  log.info({ widgetId, userId: auth.userId }, 'Widget updated');
  sendJsonResponse(res, 200, { widget: updated });
  return true;
}

export async function handleDeleteOwnedWidget(
  req: IncomingMessage,
  res: ServerResponse,
  widgetId: string,
  clearLocalState: (id: string) => void
): Promise<boolean> {
  const auth = await requireAuth(req, res);
  if (!auth) return true;

  const config = await loadStoredWidget<WidgetConfig>(widgetId);
  if (!config) {
    sendError(res, 'Widget not found', 404);
    return true;
  }
  if (config.ownerId !== auth.userId) {
    sendError(res, 'Not authorized', 403);
    return true;
  }

  await deleteStoredWidget(widgetId);
  clearLocalState(widgetId);

  log.info({ widgetId, userId: auth.userId }, 'Widget deleted');
  sendJsonResponse(res, 200, { deleted: true });
  return true;
}
