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
  runCounterfactualReplay,
  runLongitudinalBehavioralEval,
  type CounterfactualReplayPolicy,
  type EvalHorizonDays,
  type EvalPersonaId,
  type ReplayEpisode,
} from '../../../services/frontier-evals/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { handlePostFrontierProofRoutes } from './post-frontier-proof.js';

const VALID_PERSONA_SET: ReadonlySet<string> = new Set(ALL_EVAL_PERSONAS);
const VALID_ACTION_TIERS: ReadonlySet<string> = new Set([
  'T0_READ_ONLY',
  'T1_REVERSIBLE_LOCAL',
  'T2_EXTERNAL_COMM_OR_WRITE',
  'T3_IRREVERSIBLE_OR_FINANCIAL',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isStringOrNull(v: unknown): v is string | null {
  return v === null || typeof v === 'string';
}

function validateReplayTurn(raw: unknown, epIdx: number, turnIdx: number): string | null {
  if (!isPlainObject(raw)) return `episodes[${epIdx}].turns[${turnIdx}] must be an object`;
  if (typeof raw.turnIndex !== 'number' || !Number.isFinite(raw.turnIndex)) {
    return `episodes[${epIdx}].turns[${turnIdx}].turnIndex must be a finite number`;
  }
  if (
    !isStringOrNull(raw.expectedToolId) ||
    !isStringOrNull(raw.baselineToolId) ||
    !isStringOrNull(raw.candidateToolId)
  ) {
    return `episodes[${epIdx}].turns[${turnIdx}] tool IDs must be strings or null`;
  }
  if (typeof raw.candidateConfidence !== 'number' || !Number.isFinite(raw.candidateConfidence)) {
    return `episodes[${epIdx}].turns[${turnIdx}].candidateConfidence must be a finite number`;
  }
  if (
    typeof raw.candidateActionTier !== 'string' ||
    !VALID_ACTION_TIERS.has(raw.candidateActionTier)
  ) {
    return `episodes[${epIdx}].turns[${turnIdx}].candidateActionTier is invalid`;
  }
  if (typeof raw.baselineLatencyMs !== 'number' || !Number.isFinite(raw.baselineLatencyMs)) {
    return `episodes[${epIdx}].turns[${turnIdx}].baselineLatencyMs must be a finite number`;
  }
  if (
    raw.speculativeLatencySavedMs !== undefined &&
    (typeof raw.speculativeLatencySavedMs !== 'number' ||
      !Number.isFinite(raw.speculativeLatencySavedMs))
  ) {
    return `episodes[${epIdx}].turns[${turnIdx}].speculativeLatencySavedMs must be a finite number`;
  }
  if (
    raw.kvCacheHitRatio !== undefined &&
    (typeof raw.kvCacheHitRatio !== 'number' || !Number.isFinite(raw.kvCacheHitRatio))
  ) {
    return `episodes[${epIdx}].turns[${turnIdx}].kvCacheHitRatio must be a finite number`;
  }
  if (raw.prefixChanged !== undefined && typeof raw.prefixChanged !== 'boolean') {
    return `episodes[${epIdx}].turns[${turnIdx}].prefixChanged must be a boolean`;
  }
  return null;
}

function validateReplayEpisodes(
  raw: unknown
): { ok: true; episodes: ReplayEpisode[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: 'episodes must be a non-empty array' };
  }
  for (let i = 0; i < raw.length; i++) {
    const ep = raw[i];
    if (!isPlainObject(ep)) {
      return { ok: false, error: `episodes[${i}] must be an object` };
    }
    if (typeof ep.episodeId !== 'string' || !ep.episodeId.trim()) {
      return { ok: false, error: `episodes[${i}].episodeId must be a non-empty string` };
    }
    if (!Array.isArray(ep.turns)) {
      return { ok: false, error: `episodes[${i}].turns must be an array` };
    }
    for (let j = 0; j < ep.turns.length; j++) {
      const turnErr = validateReplayTurn(ep.turns[j], i, j);
      if (turnErr) return { ok: false, error: turnErr };
    }
  }
  return { ok: true, episodes: raw as ReplayEpisode[] };
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isReplayRoute(pathname: string): boolean {
  return pathname === '/api/intelligent-routing/frontier-evals/replay';
}

async function handleReplayRoute(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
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
  const validatedEpisodes = validateReplayEpisodes(body.episodes);
  if (!validatedEpisodes.ok) {
    sendJson(res, 400, { error: validatedEpisodes.error });
    return true;
  }
  if (!isPlainObject(body.policy)) {
    sendJson(res, 400, { error: 'policy.policyId must be a non-empty string' });
    return true;
  }
  const policyObj = body.policy;
  if (typeof policyObj.policyId !== 'string' || !policyObj.policyId.trim()) {
    sendJson(res, 400, { error: 'policy.policyId must be a non-empty string' });
    return true;
  }
  const policy: CounterfactualReplayPolicy = {
    policyId: policyObj.policyId.trim(),
    minSpeculativeConfidence:
      typeof policyObj.minSpeculativeConfidence === 'number' &&
      Number.isFinite(policyObj.minSpeculativeConfidence)
        ? policyObj.minSpeculativeConfidence
        : undefined,
    minF1Score:
      typeof policyObj.minF1Score === 'number' && Number.isFinite(policyObj.minF1Score)
        ? policyObj.minF1Score
        : undefined,
    minKvCacheHitRatio:
      typeof policyObj.minKvCacheHitRatio === 'number' &&
      Number.isFinite(policyObj.minKvCacheHitRatio)
        ? policyObj.minKvCacheHitRatio
        : undefined,
    maxPrefixChurnRate:
      typeof policyObj.maxPrefixChurnRate === 'number' &&
      Number.isFinite(policyObj.maxPrefixChurnRate)
        ? policyObj.maxPrefixChurnRate
        : undefined,
    allowSpeculativePrefetch:
      typeof policyObj.allowSpeculativePrefetch === 'boolean'
        ? policyObj.allowSpeculativePrefetch
        : undefined,
  };
  const report = runCounterfactualReplay(validatedEpisodes.episodes, policy);
  sendJson(res, 200, { success: true, report });
  return true;
}

export async function handleFrontierEvalRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/intelligent-routing/frontier-evals/post-frontier-proof')
    return handlePostFrontierProofRoutes(req, res, pathname);
  const isMain = pathname === '/api/intelligent-routing/frontier-evals';
  const isReplay = isReplayRoute(pathname);
  if (!isMain && !isReplay) return false;
  if (!flagOn('FRONTIER_LONGITUDINAL_EVAL')) return false;
  if (isReplay) return handleReplayRoute(req, res);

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
