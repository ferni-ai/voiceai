/**
 * Isolated-boundary platform, auth, and versioned API routes:
 * marketplace, custom-agents, diagnostics, v1/v2, migration/identity, account, auth monitoring.
 *
 * @module servers/api/bootstrap/platform-routes
 */

import type http from 'http';
import { handleMarketplaceRoutes } from '../../../api/marketplace-routes.js';
import { handleCustomAgentRoutes } from '../../../api/custom-agent/index.js';
import { handleDiagnosticsRoutes } from '../../../api/handoff-diagnostics.js';
import { handleV1Routes } from '../../../api/v1/index.js';
import { handleV2Routes } from '../../../api/v2/index.js';
import handleMigrationRoutes from '../../../api/migration-routes.js';
import handleAccountRoutes from '../../../api/account-routes.js';
import handleAuthMonitoringRoutes from '../../../api/auth-monitoring-routes.js';
import handleSessionAccentRoutes from '../../../api/session-accent-routes.js';
import { handleFrontierDistributedLeaseRoute } from '../routes/frontier-distributed-lease.js';
import { runIsolatedRoute } from './route-helpers.js';

async function dispatchMarketplaceAndVersionedRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname.startsWith('/api/marketplace/')) {
    const handled = await runIsolatedRoute('Marketplace', res, () =>
      handleMarketplaceRoutes(req, res, pathname, parsedUrl)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/custom-agents')) {
    const handled = await runIsolatedRoute('Custom agent', res, () =>
      handleCustomAgentRoutes(req, res, pathname, parsedUrl)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/admin/marketplace')) {
    const handled = await runIsolatedRoute('Marketplace admin', res, async () => {
      const { handleMarketplaceAdminRoutes } =
        await import('../../../api/routes/marketplace-admin.js');
      return handleMarketplaceAdminRoutes(req, res, pathname);
    });
    if (handled) return true;
  }

  const diagnosticsHandled = await runIsolatedRoute('Diagnostics', res, () =>
    handleDiagnosticsRoutes(req, res, pathname, parsedUrl)
  );
  if (diagnosticsHandled) return true;

  if (pathname.startsWith('/api/v1/')) {
    const handled = await runIsolatedRoute('API v1', res, () =>
      handleV1Routes(req, res, pathname, parsedUrl)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/v2/')) {
    const handled = await runIsolatedRoute('API v2', res, () => handleV2Routes(req, res, pathname));
    if (handled) return true;
  }

  return false;
}

/**
 * Dispatches isolated platform, versioned API, account, and auth-monitoring routes.
 */
export async function dispatchPlatformRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname === '/api/frontier/distributed-lease') {
    const handled = await runIsolatedRoute('Frontier distributed lease', res, () =>
      handleFrontierDistributedLeaseRoute(req, res, pathname)
    );
    if (handled) return true;
  }

  if (await dispatchMarketplaceAndVersionedRoutes(req, res, pathname, parsedUrl)) {
    return true;
  }

  if (pathname.startsWith('/api/auth/migrat') || pathname.startsWith('/api/identity/')) {
    const handled = await runIsolatedRoute('Migration', res, () =>
      handleMigrationRoutes(req, res, pathname)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/account')) {
    const handled = await runIsolatedRoute('Account', res, () =>
      handleAccountRoutes(req, res, pathname)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/session/accent')) {
    const handled = await runIsolatedRoute('Session accent', res, () =>
      handleSessionAccentRoutes(req, res, pathname)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/auth/')) {
    const handled = await runIsolatedRoute('Auth monitoring', res, () =>
      handleAuthMonitoringRoutes(req, res, pathname)
    );
    if (handled) return true;
  }

  return false;
}
