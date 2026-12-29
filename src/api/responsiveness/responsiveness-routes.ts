/**
 * POST /api/responsiveness: the after-call "did Ferni understand you?" taps
 * (responsiveness-input.ts). Behind RESPONSIVENESS_CHECK (off: 404, as if the
 * route did not exist). Verified uid from the token, a small per-person limit,
 * a strict body, and hashed BigQuery rows only.
 *
 *   202 { ok, rows }   accepted (rows: how many answers were queued)
 *   400 / 401 / 404 / 405 / 429
 *
 * @module api/responsiveness/responsiveness-routes
 */
import type { IncomingMessage, ServerResponse } from 'http';

import { flagOn } from '../../config/env-flag.js';
import { emitEvent } from '../../services/analytics/bq-events.js';
import { createLogger } from '../../utils/safe-logger.js';
import { rateLimit, requireAuth } from '../auth-middleware.js';
import { handleCorsPreflightIfNeeded, parseBody, sendError, sendJSON } from '../helpers.js';
import { responsivenessBodySchema, responsivenessRows } from './responsiveness-input.js';

const log = createLogger({ module: 'Responsiveness' });

export const RESPONSIVENESS_PATH = '/api/responsiveness';
/** A person answers after some calls, never many an hour. */
const LIMIT = { keyPrefix: 'responsiveness', maxRequests: 10, windowMs: 3_600_000 } as const;

export interface ResponsivenessDeps {
  enabled: () => boolean;
  /** Verify the caller, or answer 401 and return null. */
  authenticate: (req: IncomingMessage, res: ServerResponse) => Promise<{ userId: string } | null>;
  emit: typeof emitEvent;
}

const defaultDeps: ResponsivenessDeps = {
  enabled: () => flagOn('RESPONSIVENESS_CHECK'),
  authenticate: requireAuth,
  emit: emitEvent,
};

export async function handleResponsivenessRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  deps: ResponsivenessDeps = defaultDeps
): Promise<boolean> {
  if (pathname !== RESPONSIVENESS_PATH) return false;
  const answer = (status: number, message: string): true => (sendError(res, message, status), true);
  if (!deps.enabled()) return answer(404, 'Not found');
  if (handleCorsPreflightIfNeeded(req, res)) return true;
  if (req.method !== 'POST') return answer(405, 'Method not allowed');
  const caller = await deps.authenticate(req, res);
  if (!caller) return true;
  const keyGenerator = (): string => `user:${caller.userId}`;
  if (rateLimit(req, res, { ...LIMIT, keyGenerator })) return true;
  let raw: unknown;
  try {
    raw = await parseBody(req, { maxBytes: 1024 });
  } catch {
    return answer(400, 'Invalid JSON body');
  }
  const parsed = responsivenessBodySchema.safeParse(raw);
  if (!parsed.success) {
    // Paths only: an issue message can echo a value the client sent
    return answer(
      400,
      `Invalid answer: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`
    );
  }
  const rows = responsivenessRows(caller.userId, parsed.data);
  const queued = rows.filter(({ row, ids }) => deps.emit('call_events', row, ids)).length;
  if (queued < rows.length)
    log.warn({ queued, answered: rows.length }, 'Responsiveness rows not all queued');
  sendJSON(res, { ok: true, rows: queued }, 202);
  return true;
}
