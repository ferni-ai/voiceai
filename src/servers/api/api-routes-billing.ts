/**
 * Admin and billing API route mounts (admin analytics/batch/webhooks/music,
 * Stripe subscriptions, monetization, and Apple IAP).
 */

import type http from 'http';
import { createLogger } from '../../utils/safe-logger.js';
import { handleAdminRoutes } from '../../api/admin-routes.js';
import { handleAppleRoutes, isAppleRoute } from '../../api/apple-iap-routes.js';
import { optionalAuthAsync } from '../../api/auth-middleware.js';
import { handleBatchOperationsRoutes } from '../../api/batch-operations-routes.js';
import { parseRawBody } from '../../api/helpers.js';
import { serveMonetizationRoute } from '../../api/monetization-http.js';
import { isMonetizationRoute } from '../../api/monetization-routes.js';
import { handleMusicAnalyticsRoutes } from '../../api/music-analytics-routes.js';
import { handleSessionAnalyticsRoutes } from '../../api/session-analytics-routes.js';
import { handleSubscriptionRequest, isSubscriptionRoute } from '../../api/subscription-routes.js';
import { handleWebhookManagementRoutes } from '../../api/webhook-management-routes.js';

const log = createLogger({ module: 'APIServer' });

async function handleSubscriptionEndpoint(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  try {
    const isWebhook = pathname.endsWith('/webhook');
    let authUserId: string | undefined;
    let isAdmin = false;
    if (!isWebhook) {
      const auth = await optionalAuthAsync(req);
      if (auth) {
        authUserId = auth.userId;
        isAdmin = auth.isAdmin;
      }
    }

    let body: unknown = undefined;
    if (req.method === 'POST' || req.method === 'PUT') {
      const rawBody = await parseRawBody(req, { timeoutMs: 30000, maxBytes: 1024 * 1024 });
      if (isWebhook) {
        body = rawBody;
      } else {
        try {
          body = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          body = rawBody;
        }
      }
    }

    const response = await handleSubscriptionRequest({
      method: req.method || 'GET',
      pathname,
      query: Object.fromEntries(parsedUrl.searchParams),
      body,
      headers: req.headers,
      authUserId,
      isAdmin,
    });
    res.writeHead(response.status, response.headers);
    res.end(JSON.stringify(response.body));
    return true;
  } catch (err) {
    log.error({ error: String(err) }, 'Subscription route error');
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Internal server error' }));
    return true;
  }
}

export async function handleAdminAndBillingRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/admin/analytics') &&
    (await handleSessionAnalyticsRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/admin/batch') &&
    (await handleBatchOperationsRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/admin/webhooks') &&
    (await handleWebhookManagementRoutes(req, res, pathname))
  )
    return true;
  if (
    pathname.startsWith('/api/admin/music-analytics') &&
    (await handleMusicAnalyticsRoutes(req, res, pathname, parsedUrl))
  )
    return true;
  if (pathname.startsWith('/api/admin/') && (await handleAdminRoutes(req, res, pathname)))
    return true;

  if (isSubscriptionRoute(pathname)) {
    return handleSubscriptionEndpoint(req, res, pathname, parsedUrl);
  }

  if (isMonetizationRoute(pathname)) {
    await serveMonetizationRoute(req, res, pathname, parsedUrl.searchParams);
    return true;
  }

  if (isAppleRoute(pathname)) {
    try {
      if (await handleAppleRoutes(req, res)) return true;
    } catch (err) {
      log.error({ error: String(err) }, 'Apple IAP route error');
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
      return true;
    }
  }

  return false;
}
