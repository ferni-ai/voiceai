/**
 * Frontier 2027 Longitudinal Behavioral Eval Route:
 * - POST /api/intelligent-routing/frontier-evals — executes the deterministic
 *   30-day or 365-day Better-Than-Human behavioral evaluation suite.
 *
 * Mounted inside `handleIntelligentRoutingRoutes` AFTER `requireAdmin`.
 * Uses shared `parseJsonBodySafe` (413/400 bounded) and is flag-gated behind
 * `FRONTIER_LONGITUDINAL_EVAL` (byte-identical off behavior when flag is off).
 *
 * @module servers/api/routes/frontier-evals
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  ALL_EVAL_PERSONAS,
  runLongitudinalBehavioralEval,
  type EvalHorizonDays,
  type EvalPersonaId,
} from '../../../services/frontier-evals/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { handlePostFrontierProofRoutes } from './post-frontier-proof.js';

const VALID_PERSONA_SET: ReadonlySet<string> = new Set(ALL_EVAL_PERSONAS);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

export async function handleFrontierEvalRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/intelligent-routing/frontier-evals/post-frontier-proof')
    return handlePostFrontierProofRoutes(req, res, pathname);
  if (pathname !== '/api/intelligent-routing/frontier-evals') return false;
  if (!flagOn('FRONTIER_LONGITUDINAL_EVAL')) return false;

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

  let horizonDays: EvalHorizonDays = 30;
  if (body.horizonDays !== undefined) {
    if (body.horizonDays !== 30 && body.horizonDays !== 365) {
      sendJson(res, 400, { error: 'horizonDays must be 30 or 365' });
      return true;
    }
    horizonDays = body.horizonDays;
  }

  let seed: number | undefined;
  if (body.seed !== undefined) {
    if (typeof body.seed !== 'number' || !Number.isFinite(body.seed)) {
      sendJson(res, 400, { error: 'seed must be a finite number' });
      return true;
    }
    seed = body.seed;
  }

  let personas: EvalPersonaId[] | undefined;
  if (body.personas !== undefined) {
    if (
      !Array.isArray(body.personas) ||
      body.personas.length === 0 ||
      body.personas.length > ALL_EVAL_PERSONAS.length ||
      !body.personas.every(
        (p): p is EvalPersonaId => typeof p === 'string' && VALID_PERSONA_SET.has(p)
      )
    ) {
      sendJson(res, 400, { error: 'personas must be a non-empty list of valid eval persona IDs' });
      return true;
    }
    personas = body.personas;
  }

  const summary = runLongitudinalBehavioralEval({ horizonDays, seed, personas });
  sendJson(res, 200, { success: true, summary });
  return true;
}
