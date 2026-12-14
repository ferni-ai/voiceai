/**
 * Every POST /api/landing/ai/* may reach Gemini, and the routes are public, so
 * they share one bucket per visitor (per IP unless signed in).
 *
 * @module api/landing-ai-limit
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { rateLimit } from './auth-middleware.js';

/** Landing AI calls one IP may make a minute: a curious visitor hovers and asks a few dozen. */
export const LANDING_AI_PER_IP_PER_MINUTE = 30;

/** True when the call was over the limit and a 429 has been sent. */
export function limitLandingAi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  method: string
): boolean {
  if (!pathname.startsWith('/api/landing/ai/') || method !== 'POST') return false;
  return rateLimit(req, res, {
    maxRequests: LANDING_AI_PER_IP_PER_MINUTE,
    windowMs: 60_000,
    keyPrefix: 'landing-ai',
  });
}
