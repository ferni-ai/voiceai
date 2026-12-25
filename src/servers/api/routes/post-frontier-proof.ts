/**
 * Post-Frontier P6 API Route (mounted inside `frontier-evals.ts` after `requireAdmin`):
 * - POST /api/intelligent-routing/frontier-evals/post-frontier-proof
 *
 * Executes the live 7-engine quantitative benchmark invoking production
 * intelligence engines on seeded held-out datasets against honest baselines.
 * Flag-gated behind `POST_FRONTIER_PROOF_SUITE` (default `off`).
 *
 * @module servers/api/routes/post-frontier-proof
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import { runPostFrontierProofSuite } from '../../../services/post-frontier/post-frontier-proof-suite.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PROOF_PATH = '/api/intelligent-routing/frontier-evals/post-frontier-proof';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

export async function handlePostFrontierProofRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PROOF_PATH) return false;
  if (!flagOn('POST_FRONTIER_PROOF_SUITE')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const body = parsed as Record<string, unknown>;
  let seed = 2028;
  if (body.seed !== undefined) {
    if (typeof body.seed !== 'number' || !Number.isFinite(body.seed)) {
      sendJson(res, 400, { error: 'seed must be a finite number' });
      return true;
    }
    seed = body.seed;
  }

  const report = runPostFrontierProofSuite(seed);
  sendJson(res, 200, { success: true, report });
  return true;
}
