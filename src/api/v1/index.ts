/**
 * API v1 Router
 *
 * Central router for all versioned API endpoints.
 * Provides stable API contracts with versioning support.
 *
 * Route Structure:
 * /api/v1/
 * ├── /admin/*       - Admin-only APIs (requires admin auth)
 * │   ├── /flags/*   - Feature flag management
 * │   ├── /agents/*  - Agent management
 * │   ├── /monitoring/* - System monitoring
 * │   └── /evalops/* - Evaluation operations
 * ├── /developers/*  - Developer console APIs (Firebase auth)
 * │   ├── /auth/*    - Authentication (verify, session, logout)
 * │   └── /keys/*    - API key management (list, create, rotate, revoke)
 * ├── /user/*        - User-facing APIs
 * ├── /voice/*       - Voice authentication APIs
 * ├── /trust/*       - Trust system APIs
 * └── /public/*      - Public APIs (no auth required)
 *
 * @module APIv1Router
 */

import type { IncomingMessage, ServerResponse } from 'http';
import type { URL } from 'url';
import { createLogger } from '../../utils/safe-logger.js';
import { handleAdminRoutes } from './admin/index.js';
import { handleIntegrationsRoutes } from './integrations/handler.js';
import { handlePublicExperimentsRoutes } from './public/experiments.js';
import { handleSuperhumanExperimentsRoutes } from './public/superhuman-experiments.js';
import { handleDeveloperRoutes } from './developers/index.js';
import { handleFrontierEvalDeployGateRoute } from '../../servers/api/routes/frontier-eval-deploy-gate.js';
// Note: Voice auth routes (/api/voice/*) are handled directly in ui-server.js
// They are NOT under /api/v1 namespace since they're a standalone auth system

const log = createLogger({ module: 'APIv1' });

// Base path for v1 API
const BASE_PATH = '/api/v1';

/**
 * Handle all v1 API routes
 * @returns true if the request was handled
 */
export async function handleV1Routes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  // Only handle /api/v1 routes
  if (!pathname.startsWith(BASE_PATH)) {
    return false;
  }

  log.debug({ pathname, method: req.method }, 'API v1 request');

  // Admin routes
  if (pathname === `${BASE_PATH}/frontier/eval-deploy-gate`) {
    return handleFrontierEvalDeployGateRoute(req, res, pathname);
  }
  if (pathname.startsWith(`${BASE_PATH}/admin`)) {
    return handleAdminRoutes(req, res, pathname, parsedUrl);
  }

  // Integrations routes (biometrics, calendar, etc.)
  if (pathname.startsWith(`${BASE_PATH}/integrations`)) {
    return handleIntegrationsRoutes(req, res, pathname, parsedUrl);
  }

  // Developer console routes (API key management, persona creation)
  if (pathname.startsWith(`${BASE_PATH}/developers`)) {
    return handleDeveloperRoutes(req, res, pathname);
  }

  // User routes (to be migrated)
  // if (pathname.startsWith(`${BASE_PATH}/user`)) {
  //   return handleUserRoutes(req, res, pathname, parsedUrl);
  // }

  // Voice routes (to be migrated)
  // if (pathname.startsWith(`${BASE_PATH}/voice`)) {
  //   return handleVoiceRoutes(req, res, pathname, parsedUrl);
  // }

  // Trust routes (to be migrated)
  // if (pathname.startsWith(`${BASE_PATH}/trust`)) {
  //   return handleTrustRoutes(req, res, pathname, parsedUrl);
  // }

  // Public routes (no auth required)
  if (pathname.startsWith(`${BASE_PATH}/public/superhuman`)) {
    return handleSuperhumanExperimentsRoutes(req, res, pathname, parsedUrl);
  }

  if (pathname.startsWith(`${BASE_PATH}/public/experiments`)) {
    return handlePublicExperimentsRoutes(req, res, pathname, parsedUrl);
  }

  // Route not matched in v1
  return false;
}

export default { handleV1Routes };

// Re-export sub-routers
export { handleAdminRoutes } from './admin/index.js';
export { handleIntegrationsRoutes } from './integrations/handler.js';
export { handlePublicExperimentsRoutes } from './public/experiments.js';
export { handleSuperhumanExperimentsRoutes } from './public/superhuman-experiments.js';
export { handleDeveloperRoutes } from './developers/index.js';
