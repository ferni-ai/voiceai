/**
 * Garden API Routes (Seed Fund)
 *
 * Handles the Seed Fund community contribution system.
 * Integrates with Stripe for payments and Firestore for tracking.
 *
 * Route handlers live in sibling `garden/*.ts` modules; this module owns
 * CORS, rate limiting, authentication, and path dispatching.
 *
 * Routes:
 * - GET /api/garden/status - Get current fund status (public)
 * - GET /api/garden/user - Get authenticated user's garden
 * - POST /api/garden/plant - Create one-time contribution
 * - POST /api/garden/subscribe - Start monthly contribution
 * - PUT /api/garden/subscription - Update monthly amount
 * - DELETE /api/garden/subscription - Cancel monthly contribution
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { optionalAuthAsync, rateLimit } from './auth-middleware.js';
import { API_ERRORS } from './error-messages.js';
import { getUserId, handleCorsPreflightIfNeeded, sendError } from './helpers.js';
import {
  handleFounderStats,
  handleFounderStories,
  handleFoundersWall,
  handleMilestones,
} from './garden/founders-handlers.js';
import { handleSeedFoundersData } from './garden/founders-seed-data.js';
import { handlePersonalImpact } from './garden/personal-impact-handler.js';
import {
  handleGetStatus,
  handleGetUserGarden,
  handlePlantSeed,
} from './garden/seed-fund-handlers.js';
import {
  handleCancelMonthly,
  handleStartMonthly,
  handleUpdateMonthly,
} from './garden/subscription-handlers.js';

/**
 * Main route handler for garden routes
 */
export async function handleGardenRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (!pathname.startsWith('/api/garden')) {
    return false;
  }

  if (handleCorsPreflightIfNeeded(req, res)) {
    return true;
  }

  if (rateLimit(req, res, { maxRequests: 100, windowMs: 60000, keyPrefix: 'garden' })) {
    return true;
  }

  const method = req.method || 'GET';

  if (pathname === '/api/garden/status' && method === 'GET') {
    await handleGetStatus(req, res);
    return true;
  }

  if (pathname === '/api/garden/admin/seed' && method === 'POST') {
    await handleSeedFoundersData(req, res);
    return true;
  }

  // Auth strategy for garden routes:
  // 1. Try Firebase auth (preferred) - sets userId to Firebase UID
  // 2. Fall back to userId from query params or X-User-Id header (legacy device IDs)
  const auth = await optionalAuthAsync(req);
  const userId = auth?.userId || getUserId(req, parsedUrl);

  if (!userId) {
    sendError(res, API_ERRORS.USER_ID_REQUIRED, 401);
    return true;
  }

  if (auth) {
    // SECURITY: Use x-firebase-uid (preferred over deprecated x-user-id)
    (req.headers as Record<string, string | string[] | undefined>)['x-firebase-uid'] = auth.userId;
  }

  if (pathname === '/api/garden/user' && method === 'GET') {
    await handleGetUserGarden(req, res, userId);
    return true;
  }

  if (pathname === '/api/garden/plant' && method === 'POST') {
    await handlePlantSeed(req, res, auth); // verified caller only: no legacy device ids
    return true;
  }

  if (pathname === '/api/garden/subscribe' && method === 'POST') {
    await handleStartMonthly(req, res, userId, auth?.userId);
    return true;
  }

  if (pathname === '/api/garden/subscription' && method === 'PUT') {
    await handleUpdateMonthly(req, res, userId);
    return true;
  }

  if (pathname === '/api/garden/subscription' && method === 'DELETE') {
    await handleCancelMonthly(req, res, userId);
    return true;
  }

  if (pathname === '/api/garden/founder-stats' && method === 'GET') {
    await handleFounderStats(res);
    return true;
  }

  if (pathname === '/api/garden/founders-wall' && method === 'GET') {
    await handleFoundersWall(res);
    return true;
  }

  if (pathname === '/api/garden/founder-stories' && method === 'GET') {
    await handleFounderStories(res);
    return true;
  }

  if (pathname === '/api/garden/milestones' && method === 'GET') {
    await handleMilestones(res);
    return true;
  }

  if (pathname.startsWith('/api/garden/personal-impact/') && method === 'GET') {
    const requestedUserId = pathname.split('/').pop();
    if (requestedUserId !== userId) {
      sendError(res, 'Unauthorized', 403);
      return true;
    }
    await handlePersonalImpact(res, userId);
    return true;
  }

  return false;
}

export default handleGardenRoutes;
