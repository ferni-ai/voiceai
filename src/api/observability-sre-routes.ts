/**
 * Admin-only SRE observability routes:
 * - GET /api/observability/slo-burn
 * - GET /api/observability/trace-waterfall?windowMinutes=60
 *
 * Caller MUST have already passed `requireAdmin` in `observability-routes.ts`.
 * Strictly zero PII in all returned payloads.
 *
 * @module api/observability-sre-routes
 */
import type { IncomingMessage, ServerResponse } from 'http';

// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import { evaluateFleetSloBurn, getTraceWaterfall } from '../services/sre/burn-rate-service.js';

import { sendError, sendJSON } from './helpers.js';

const DEFAULT_WATERFALL_WINDOW_MINUTES = 60;
const MIN_WATERFALL_WINDOW_MINUTES = 1;
const MAX_WATERFALL_WINDOW_MINUTES = 1440;

const ADMIN_OBSERVABILITY_PATHS = new Set([
  '/api/observability/routing-dashboard',
  '/api/observability/slo-burn',
  '/api/observability/trace-waterfall',
]);

/** True when `pathname` requires `requireAdmin` (401/403 without admin auth). */
export function isAdminPath(pathname: string): boolean {
  return ADMIN_OBSERVABILITY_PATHS.has(pathname);
}

function parseBoundedWindowMinutes(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return DEFAULT_WATERFALL_WINDOW_MINUTES;
  if (!/^\d+$/.test(raw.trim())) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_WATERFALL_WINDOW_MINUTES ||
    parsed > MAX_WATERFALL_WINDOW_MINUTES
  ) {
    return null;
  }
  return parsed;
}

/**
 * Handles SRE burn-rate and trace-waterfall admin endpoints.
 * Returns `true` when the request matched and was handled.
 */
export async function handleObservabilitySreRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL
): Promise<boolean> {
  if (pathname === '/api/observability/slo-burn' && req.method === 'GET') {
    const report = await evaluateFleetSloBurn({ notify: false });
    sendJSON(res, report);
    return true;
  }

  if (pathname === '/api/observability/trace-waterfall' && req.method === 'GET') {
    const windowMinutes = parseBoundedWindowMinutes(url.searchParams.get('windowMinutes'));
    if (windowMinutes === null) {
      sendError(
        res,
        `windowMinutes must be an integer between ${MIN_WATERFALL_WINDOW_MINUTES} and ${MAX_WATERFALL_WINDOW_MINUTES}`,
        400
      );
      return true;
    }
    const waterfall = await getTraceWaterfall({ windowMinutes });
    sendJSON(res, waterfall);
    return true;
  }

  return false;
}
