/**
 * Isolated-boundary feature routes dispatched between engagement and group-conversation routes:
 * insights, superhuman metrics, visual storytelling, share cards, creative/musical you, games.
 *
 * @module servers/api/bootstrap/early-feature-routes
 */

import type http from 'http';
import { handleInsightsRoutes } from '../../../api/insights-routes.js';
import { handleSuperhumanMetricsRoutes } from '../../../api/superhuman-metrics-routes.js';
import { handleVisualStorytellingRoutes } from '../../../api/visual-storytelling-routes.js';
import { handleShareRoutes } from '../../../api/routes/share-routes.js';
import { handleCreativeYouRoutes } from '../../../api/routes/creative-you-routes.js';
import { handleMusicalYouRoutes } from '../../../api/routes/musical-you-routes.js';
import { handleFrontierCommitmentWatchdogRoute } from '../routes/frontier-commitment-watchdog.js';
import { runIsolatedRoute } from './route-helpers.js';

async function dispatchShareAndCreativeRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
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
  return false;
}

/**
 * Dispatches early isolated feature routes (preserving exact text/JSON 500 contracts).
 */
export async function dispatchEarlyFeatureRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname === '/api/frontier/commitment-watchdog') {
    const handled = await runIsolatedRoute('Frontier commitment watchdog', res, () =>
      handleFrontierCommitmentWatchdogRoute(req, res, pathname)
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/insights/')) {
    const handled = await runIsolatedRoute(
      'Insights',
      res,
      () => handleInsightsRoutes(req, res, pathname, parsedUrl),
      'text'
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/superhuman/')) {
    const handled = await runIsolatedRoute(
      'Superhuman metrics',
      res,
      () => handleSuperhumanMetricsRoutes(req, res, pathname, parsedUrl),
      'text'
    );
    if (handled) return true;
  }

  if (pathname.startsWith('/api/visual-storytelling/')) {
    const handled = await runIsolatedRoute('Visual storytelling', res, () =>
      handleVisualStorytellingRoutes(req, res, pathname)
    );
    if (handled) return true;
  }

  return runIsolatedRoute('Share', res, () =>
    dispatchShareAndCreativeRoutes(req, res, pathname, parsedUrl)
  );
}
