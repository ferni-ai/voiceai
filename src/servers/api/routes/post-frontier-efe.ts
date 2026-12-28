/**
 * Post-Frontier P1 API Route (mounted in `intelligent-routing.ts` after `requireAdmin`):
 * - POST /api/intelligent-routing/post-frontier/efe — evaluates variational
 *   Expected Free Energy G(pi) and optional epistemic question ranking.
 *
 * Gated behind `POST_FRONTIER_ACTIVE_INFERENCE` (default `off`, byte-identical off behavior).
 *
 * @module servers/api/routes/post-frontier-efe
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateActiveInferencePolicy,
  LATENT_STATES,
  type ActiveInferenceInput,
  type CandidateEpistemicQuestion,
  type LatentHumanState,
} from '../../../services/post-frontier/active-inference-efe.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const EFE_PATH = '/api/intelligent-routing/post-frontier/efe';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNonNeg(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function parseBelief(raw: unknown): Partial<Record<LatentHumanState, number>> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const out: Partial<Record<LatentHumanState, number>> = {};
  let validCount = 0;
  for (const state of LATENT_STATES) {
    const val = rec[state];
    if (val === undefined) continue;
    if (!isFiniteNonNeg(val)) return null;
    out[state] = val;
    validCount += 1;
  }
  return validCount > 0 ? out : null;
}

function parseQuestions(raw: unknown): CandidateEpistemicQuestion[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 8) return null;
  const out: CandidateEpistemicQuestion[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const q = item as Record<string, unknown>;
    if (typeof q.id !== 'string' || !q.id.trim()) return null;
    if (typeof q.text !== 'string' || !q.text.trim() || q.text.length > 240) return null;
    const weights = parseBelief(q.diagnosticWeights);
    if (!weights) return null;
    out.push({ id: q.id, text: q.text, diagnosticWeights: weights });
  }
  return out;
}

function parseEfeInput(body: Record<string, unknown>): ActiveInferenceInput | null {
  const stateBelief = parseBelief(body.stateBelief);
  if (!stateBelief) return null;
  if (body.precisionGamma !== undefined && !isFiniteNonNeg(body.precisionGamma)) return null;
  if (
    body.interruptionCostMultiplier !== undefined &&
    !isFiniteNonNeg(body.interruptionCostMultiplier)
  ) {
    return null;
  }
  if (body.safetyHold !== undefined && typeof body.safetyHold !== 'boolean') return null;
  const candidateQuestions = parseQuestions(body.candidateQuestions);
  if (candidateQuestions === null) return null;

  return {
    stateBelief,
    ...(body.precisionGamma !== undefined ? { precisionGamma: body.precisionGamma } : {}),
    ...(body.interruptionCostMultiplier !== undefined
      ? { interruptionCostMultiplier: body.interruptionCostMultiplier }
      : {}),
    ...(candidateQuestions.length > 0 ? { candidateQuestions } : {}),
    ...(body.safetyHold !== undefined ? { safetyHold: body.safetyHold } : {}),
  };
}

export async function handlePostFrontierEfeRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== EFE_PATH) return false;
  if (!flagOn('POST_FRONTIER_ACTIVE_INFERENCE')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseEfeInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid Active Inference payload' });
    return true;
  }

  const decision = evaluateActiveInferencePolicy(input);
  sendJson(res, 200, { success: true, decision });
  return true;
}
