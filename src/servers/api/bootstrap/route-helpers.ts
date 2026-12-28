/**
 * Shared route error-boundary and URL conversion helpers for API server dispatchers.
 *
 * @module servers/api/bootstrap/route-helpers
 */

import type http from 'http';
import type { UrlWithParsedQuery } from 'url';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'APIServer' });

/**
 * Writes a standard 500 JSON error response when a route throws before finishing.
 */
export function handleRouteError(
  res: http.ServerResponse,
  label: string,
  err: unknown,
  format: 'json' | 'text' = 'json'
): void {
  log.error({ error: String(err) }, `${label} route error`);
  if (res.writableEnded) return;

  if (format === 'text') {
    res.writeHead(500);
    res.end('Internal Server Error');
    return;
  }

  res.writeHead(500, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Internal server error' }));
}

/**
 * Executes an isolated route handler with its own 500 error boundary.
 * Returns true if the request was handled (including error termination).
 */
export async function runIsolatedRoute(
  label: string,
  res: http.ServerResponse,
  handler: () => Promise<boolean>,
  format: 'json' | 'text' = 'json'
): Promise<boolean> {
  try {
    return await handler();
  } catch (err) {
    handleRouteError(res, label, err, format);
    return true;
  }
}

/**
 * Converts a WHATWG URL into a legacy UrlWithParsedQuery without unsafe casts.
 */
export function toParsedQueryUrl(parsedUrl: URL): UrlWithParsedQuery {
  return {
    auth: null,
    hash: parsedUrl.hash || null,
    host: parsedUrl.host || null,
    hostname: parsedUrl.hostname || null,
    href: parsedUrl.href,
    path: `${parsedUrl.pathname}${parsedUrl.search}`,
    pathname: parsedUrl.pathname,
    port: parsedUrl.port || null,
    protocol: parsedUrl.protocol,
    query: Object.fromEntries(parsedUrl.searchParams),
    search: parsedUrl.search || null,
    slashes: true,
  };
}
