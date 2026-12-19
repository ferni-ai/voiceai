/**
 * Composed API route dispatcher preserving the exact registration order and
 * error-boundary semantics across platform, core, voice/life, feature, and commerce domains.
 *
 * @module servers/api/bootstrap/route-table
 */

import type http from 'http';
import { dispatchPlatformRoutes } from './platform-routes.js';
import { dispatchCoreRoutes } from './core-routes.js';
import { dispatchVoiceAndLifeRoutes } from './voice-and-life-routes.js';
import { dispatchFeatureRoutes } from './feature-routes.js';
import { dispatchCommerceAndAdminRoutes } from './commerce-admin-routes.js';
import { handleFrontierOutcomeAttributionRoute } from '../routes/frontier-outcome-attribution.js';
import { handleRouteError } from './route-helpers.js';

/**
 * Dispatches all API routes that run after group-conversation routes.
 * Platform routes each have isolated 500 boundaries; the remaining domain groups
 * share the unified API route 500 boundary.
 */
export async function dispatchApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await dispatchPlatformRoutes(req, res, pathname, parsedUrl)) return true;

  try {
    if (await handleFrontierOutcomeAttributionRoute(req, res, pathname)) return true;
    if (await dispatchCoreRoutes(req, res, pathname, parsedUrl)) return true;
    if (await dispatchVoiceAndLifeRoutes(req, res, pathname, parsedUrl)) return true;
    if (await dispatchFeatureRoutes(req, res, pathname, parsedUrl)) return true;
    if (await dispatchCommerceAndAdminRoutes(req, res, pathname, parsedUrl)) return true;
    return false;
  } catch (err) {
    handleRouteError(res, 'API', err);
    return true;
  }
}
