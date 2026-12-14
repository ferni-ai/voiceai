/**
 * Isolated API route mounts (engagement, insights, superhuman, share/creative/games,
 * group, marketplace, custom agents, diagnostics, v1/v2, identity/account/auth).
 */

import type http from 'http';
import { createLogger } from '../../utils/safe-logger.js';
import handleAccountRoutes from '../../api/account-routes.js';
import handleAuthMonitoringRoutes from '../../api/auth-monitoring-routes.js';
import { handleCustomAgentRoutes } from '../../api/custom-agent/index.js';
import { handleEngagementRoutes } from '../../api/engagement-routes.js';
import { handleGroupConversationRoutes } from '../../api/group-conversation-handler.js';
import { handleDiagnosticsRoutes } from '../../api/handoff-diagnostics.js';
import { handleInsightsRoutes } from '../../api/insights-routes.js';
import { handleMarketplaceRoutes } from '../../api/marketplace-routes.js';
import handleMigrationRoutes from '../../api/migration-routes.js';
import { handleCreativeYouRoutes } from '../../api/routes/creative-you-routes.js';
import { handleGamesRoutes } from '../../api/routes/games.js';
import { handleMusicalYouRoutes } from '../../api/routes/musical-you-routes.js';
import { handleShareRoutes } from '../../api/routes/share-routes.js';
import handleSessionAccentRoutes from '../../api/session-accent-routes.js';
import { handleSuperhumanMetricsRoutes } from '../../api/superhuman-metrics-routes.js';
import { handleV1Routes } from '../../api/v1/index.js';
import { handleV2Routes } from '../../api/v2/index.js';
import { handleVisualStorytellingRoutes } from '../../api/visual-storytelling-routes.js';

const log = createLogger({ module: 'APIServer' });

async function runIsolatedRoute(
  res: http.ServerResponse,
  label: string,
  fn: () => Promise<boolean>,
  plainTextError = false
): Promise<boolean> {
  try {
    return await fn();
  } catch (err) {
    log.error({ error: String(err) }, label);
    if (!res.writableEnded) {
      if (plainTextError) {
        res.writeHead(500);
        res.end('Internal Server Error');
      } else {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
      }
    }
    return true;
  }
}

async function handleConsumerIsolatedRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    await runIsolatedRoute(res, 'Engagement route error', () =>
      handleEngagementRoutes(req, res, pathname, parsedUrl)
    )
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/insights/') &&
    (await runIsolatedRoute(
      res,
      'Insights route error',
      () => handleInsightsRoutes(req, res, pathname, parsedUrl),
      true
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/superhuman/') &&
    (await runIsolatedRoute(
      res,
      'Superhuman metrics route error',
      () => handleSuperhumanMetricsRoutes(req, res, pathname, parsedUrl),
      true
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/visual-storytelling/') &&
    (await runIsolatedRoute(res, 'Visual storytelling route error', () =>
      handleVisualStorytellingRoutes(req, res, pathname)
    ))
  ) {
    return true;
  }
  if (
    await runIsolatedRoute(res, 'Share route error', async () => {
      if (pathname.startsWith('/api/share/') || pathname.startsWith('/share/')) {
        if (await handleShareRoutes(req, res, pathname)) return true;
      }
      if (pathname.startsWith('/api/creative')) {
        const query = new URLSearchParams(parsedUrl.search || '');
        if (await handleCreativeYouRoutes(req, res, pathname, query)) return true;
      }
      if (pathname.startsWith('/api/musical')) {
        const query = new URLSearchParams(parsedUrl.search || '');
        if (await handleMusicalYouRoutes(req, res, pathname, query)) return true;
      }
      if (pathname.startsWith('/api/games')) {
        if (await handleGamesRoutes(req, res, pathname, parsedUrl)) return true;
      }
      return false;
    })
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/group/') &&
    (await runIsolatedRoute(res, 'Group conversation route error', () =>
      handleGroupConversationRoutes(req, res)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/marketplace/') &&
    (await runIsolatedRoute(res, 'Marketplace route error', () =>
      handleMarketplaceRoutes(req, res, pathname, parsedUrl)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/custom-agents') &&
    (await runIsolatedRoute(res, 'Custom agent route error', () =>
      handleCustomAgentRoutes(req, res, pathname, parsedUrl)
    ))
  ) {
    return true;
  }
  return false;
}

async function handleVersionedAuthRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (
    pathname.startsWith('/api/admin/marketplace') &&
    (await runIsolatedRoute(res, 'Marketplace admin route error', async () => {
      const { handleMarketplaceAdminRoutes } =
        await import('../../api/routes/marketplace-admin.js');
      return handleMarketplaceAdminRoutes(req, res, pathname);
    }))
  ) {
    return true;
  }
  if (
    await runIsolatedRoute(res, 'Diagnostics route error', () =>
      handleDiagnosticsRoutes(req, res, pathname, parsedUrl)
    )
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/v1/') &&
    (await runIsolatedRoute(res, 'API v1 route error', () =>
      handleV1Routes(req, res, pathname, parsedUrl)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/v2/') &&
    (await runIsolatedRoute(res, 'API v2 route error', () => handleV2Routes(req, res, pathname)))
  ) {
    return true;
  }
  if (
    (pathname.startsWith('/api/auth/migrat') || pathname.startsWith('/api/identity/')) &&
    (await runIsolatedRoute(res, 'Migration route error', () =>
      handleMigrationRoutes(req, res, pathname)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/account') &&
    (await runIsolatedRoute(res, 'Account route error', () =>
      handleAccountRoutes(req, res, pathname)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/session/accent') &&
    (await runIsolatedRoute(res, 'Session accent route error', () =>
      handleSessionAccentRoutes(req, res, pathname)
    ))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/api/auth/') &&
    (await runIsolatedRoute(res, 'Auth monitoring route error', () =>
      handleAuthMonitoringRoutes(req, res, pathname)
    ))
  ) {
    return true;
  }
  return false;
}

export async function handleEngagementApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await handleConsumerIsolatedRoutes(req, res, pathname, parsedUrl)) return true;
  return handleVersionedAuthRoutes(req, res, pathname, parsedUrl);
}
