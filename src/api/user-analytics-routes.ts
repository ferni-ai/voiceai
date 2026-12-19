/**
 * User Analytics API Routes
 *
 * Endpoints for business metrics and user activity tracking.
 * Uses raw http.IncomingMessage pattern for compatibility with ui-server.js
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  getAnalyticsSummary,
  getCurrentConcurrent,
  initializeAnalytics,
} from '../services/analytics/user-analytics.js';
import { getLogger } from '../utils/safe-logger.js';
import { requireAdmin } from './auth-middleware.js';
import { handleFrontierKvCachePlanRoute } from '../servers/api/routes/frontier-kv-cache-planner.js';

const log = getLogger().child({ module: 'user-analytics-routes' });

// Initialize analytics on module load
let initialized = false;
// Without Firestore the service answers from empty in-memory maps: zeros that are not measurements
let storeAvailable = false;

async function ensureInitialized(): Promise<void> {
  if (!initialized) {
    try {
      storeAvailable = await initializeAnalytics();
      initialized = true;
    } catch (error) {
      log.warn({ error }, 'Failed to initialize analytics');
    }
  }
}

/**
 * Check if a pathname is an analytics route
 */
export function isAnalyticsRoute(pathname: string): boolean {
  return pathname.startsWith('/api/analytics');
}

/**
 * Handle analytics API requests
 * Returns true if handled, false if not an analytics route
 */
export async function handleAnalyticsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!isAnalyticsRoute(pathname)) {
    return false;
  }

  // Usage numbers (users, subscribers, persona use, concurrency) are business
  // data: admins only. The health check carries none and stays public.
  // requireAdmin has already answered 401/403 when it returns null.
  if (pathname !== '/api/analytics/health' && !(await requireAdmin(req, res))) {
    return true;
  }

  // POST /api/analytics/kv-cache-plan - Admin KV-cache prefix stability planner
  if (pathname === '/api/analytics/kv-cache-plan' && req.method === 'POST') {
    await handleFrontierKvCachePlanRoute(req, res);
    return true;
  }

  // Ensure analytics is initialized
  await ensureInitialized();

  // GET /api/analytics/summary - Full analytics summary for dashboard
  if (pathname === '/api/analytics/summary' && req.method === 'GET') {
    if (!storeAvailable) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Analytics store unavailable' }));
      return true;
    }
    try {
      const summary = await getAnalyticsSummary();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: true,
          data: summary,
          timestamp: new Date().toISOString(),
        })
      );
    } catch (error) {
      log.error({ error }, 'Failed to get analytics summary');
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: false,
          error: 'Failed to get analytics',
        })
      );
    }
    return true;
  }

  // GET /api/analytics/concurrent - Lightweight endpoint for polling
  if (pathname === '/api/analytics/concurrent' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        concurrent: getCurrentConcurrent(),
        timestamp: new Date().toISOString(),
      })
    );
    return true;
  }

  // GET /api/analytics/health - Health check for analytics service
  if (pathname === '/api/analytics/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        service: 'user-analytics',
        initialized,
        timestamp: new Date().toISOString(),
      })
    );
    return true;
  }

  // Unknown analytics route
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Analytics endpoint not found' }));
  return true;
}
