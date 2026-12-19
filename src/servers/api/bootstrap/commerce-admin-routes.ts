/**
 * Admin, subscription, monetization, and Apple IAP routes.
 *
 * @module servers/api/bootstrap/commerce-admin-routes
 */

import type http from 'http';
import { optionalAuthAsync } from '../../../api/auth-middleware.js';
import { parseRawBody } from '../../../api/helpers.js';
import { handleSessionAnalyticsRoutes } from '../../../api/session-analytics-routes.js';
import { handleBatchOperationsRoutes } from '../../../api/batch-operations-routes.js';
import { handleWebhookManagementRoutes } from '../../../api/webhook-management-routes.js';
import { handleMusicAnalyticsRoutes } from '../../../api/music-analytics-routes.js';
import { handleAdminRoutes } from '../../../api/admin-routes.js';
import {
  handleSubscriptionRequest,
  isSubscriptionRoute,
} from '../../../api/subscription-routes.js';
import { isMonetizationRoute } from '../../../api/monetization-routes.js';
import { serveMonetizationRoute } from '../../../api/monetization-http.js';
import { handleAppleRoutes, isAppleRoute } from '../../../api/apple-iap-routes.js';
import { handleFrontierToolDriftBreakerRoute } from '../routes/frontier-tool-drift-breaker.js';
import { handleRouteError } from './route-helpers.js';

async function parseSubscriptionBody(
  req: http.IncomingMessage,
  isWebhook: boolean
): Promise<unknown> {
  if (req.method !== 'POST' && req.method !== 'PUT') return undefined;
  const rawBody = await parseRawBody(req, { timeoutMs: 30000, maxBytes: 1024 * 1024 });
  if (isWebhook) return rawBody;
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody);
  } catch {
    return rawBody;
  }
}

async function dispatchSubscriptionRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  try {
    const isWebhook = pathname.endsWith('/webhook');
    const auth = isWebhook ? null : await optionalAuthAsync(req);
    const body = await parseSubscriptionBody(req, isWebhook);

    const response = await handleSubscriptionRequest({
      method: req.method || 'GET',
      pathname,
      query: Object.fromEntries(parsedUrl.searchParams),
      body,
      headers: req.headers,
      authUserId: auth?.userId,
      isAdmin: auth?.isAdmin ?? false,
    });
    res.writeHead(response.status, response.headers);
    res.end(JSON.stringify(response.body));
    return true;
  } catch (err) {
    handleRouteError(res, 'Subscription', err);
    return true;
  }
}

async function dispatchAdminRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/admin/analytics') &&
    (await handleSessionAnalyticsRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/admin/batch') &&
    (await handleBatchOperationsRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/admin/webhooks') &&
    (await handleWebhookManagementRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/admin/music-analytics') &&
    (await handleMusicAnalyticsRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/admin/') && (await handleAdminRoutes(req, res, pathname))) {
    return true;
  }
  return false;
}

/**
 * Dispatches admin dashboard, subscription, monetization, and Apple IAP routes.
 */
export async function dispatchCommerceAndAdminRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname === '/api/frontier/tool-drift-breaker' &&
    (await handleFrontierToolDriftBreakerRoute(req, res, pathname))
  ) {
    return true;
  }

  if (await dispatchAdminRoutes(req, res, pathname, parsedUrl)) return true;

  if (isSubscriptionRoute(pathname)) {
    return dispatchSubscriptionRoute(req, res, pathname, parsedUrl);
  }

  if (isMonetizationRoute(pathname)) {
    await serveMonetizationRoute(req, res, pathname, parsedUrl.searchParams);
    return true;
  }

  if (isAppleRoute(pathname)) {
    try {
      if (await handleAppleRoutes(req, res)) return true;
    } catch (err) {
      handleRouteError(res, 'Apple IAP', err);
      return true;
    }
  }

  return false;
}
