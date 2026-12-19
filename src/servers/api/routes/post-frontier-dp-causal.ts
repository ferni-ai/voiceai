/**
 * Post-Frontier P4 (Pillar 6) API Routes (mounted inside `frontier-wisdom.ts`):
 * - POST /api/frontier/wisdom/dp-federated-aggregate
 * - POST /api/frontier/wisdom/dp-federated-shrink
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`,
 * and flag-gated behind `POST_FRONTIER_DP_FEDERATED_CAUSAL` (default `off`).
 *
 * @module servers/api/routes/post-frontier-dp-causal
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  aggregateDpCausalGradients,
  shrinkPersonalScmWithPrior,
  type ArchetypeCausalPriorEdge,
  type DpAggregationInput,
  type FederatedCausalContributor,
  type PersonalEdgeObservation,
} from '../../../services/post-frontier/dp-federated-causal.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const AGGREGATE_PATH = '/api/frontier/wisdom/dp-federated-aggregate';
const SHRINK_PATH = '/api/frontier/wisdom/dp-federated-shrink';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseAggregation(b: Record<string, unknown>): DpAggregationInput | null {
  if (typeof b.archetypeId !== 'string' || !b.archetypeId.trim()) return null;
  if (
    !Array.isArray(b.publicEdgeKeys) ||
    b.publicEdgeKeys.length === 0 ||
    b.publicEdgeKeys.length > 32 ||
    !b.publicEdgeKeys.every((k): k is string => typeof k === 'string' && k.trim().length > 0)
  ) {
    return null;
  }
  if (
    !Array.isArray(b.contributors) ||
    b.contributors.length === 0 ||
    b.contributors.length > 500
  ) {
    return null;
  }
  const contributors: FederatedCausalContributor[] = [];
  for (const item of b.contributors) {
    if (!isObj(item) || !isObj(item.edgeEffects)) return null;
    const edgeEffects: Record<string, number> = {};
    for (const [k, v] of Object.entries(item.edgeEffects)) {
      if (!isNum(v)) return null;
      edgeEffects[k] = v;
    }
    contributors.push({ edgeEffects });
  }
  if (b.epsilon !== undefined && !isNum(b.epsilon)) return null;
  if (b.delta !== undefined && !isNum(b.delta)) return null;
  if (b.clipNorm !== undefined && !isNum(b.clipNorm)) return null;
  if (b.minCohortSize !== undefined && !isNum(b.minCohortSize)) return null;
  // Never accept caller-supplied noiseSeed (would allow noise cancellation / DP bypass)
  if (b.noiseSeed !== undefined) return null;

  return {
    archetypeId: b.archetypeId,
    publicEdgeKeys: b.publicEdgeKeys,
    contributors,
    ...(b.epsilon !== undefined ? { epsilon: b.epsilon } : {}),
    ...(b.delta !== undefined ? { delta: b.delta } : {}),
    ...(b.clipNorm !== undefined ? { clipNorm: b.clipNorm } : {}),
    ...(b.minCohortSize !== undefined ? { minCohortSize: b.minCohortSize } : {}),
  };
}

function parseShrinkage(b: Record<string, unknown>): {
  archetypePrior: Record<string, ArchetypeCausalPriorEdge>;
  personalObservations: PersonalEdgeObservation[];
} | null {
  if (!isObj(b.archetypePrior) || !Array.isArray(b.personalObservations)) return null;
  const archetypePrior: Record<string, ArchetypeCausalPriorEdge> = {};
  for (const [k, raw] of Object.entries(b.archetypePrior)) {
    if (
      !isObj(raw) ||
      !isNum(raw.mean) ||
      !isNum(raw.priorVariance) ||
      !isNum(raw.noisyContributorCount)
    ) {
      return null;
    }
    archetypePrior[k] = {
      mean: raw.mean,
      priorVariance: raw.priorVariance,
      noisyContributorCount: raw.noisyContributorCount,
    };
  }
  const personalObservations: PersonalEdgeObservation[] = [];
  for (const raw of b.personalObservations) {
    if (
      !isObj(raw) ||
      typeof raw.edgeKey !== 'string' ||
      !raw.edgeKey.trim() ||
      !isNum(raw.observedMean) ||
      !isNum(raw.observationVariance) ||
      !isNum(raw.sampleCount)
    ) {
      return null;
    }
    personalObservations.push({
      edgeKey: raw.edgeKey,
      observedMean: raw.observedMean,
      observationVariance: raw.observationVariance,
      sampleCount: raw.sampleCount,
    });
  }
  return { archetypePrior, personalObservations };
}

export async function handlePostFrontierDpCausalRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== AGGREGATE_PATH && pathname !== SHRINK_PATH) return false;
  if (!flagOn('POST_FRONTIER_DP_FEDERATED_CAUSAL')) return false;

  if (!getVerifiedUserId(req)) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (!isObj(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  if (pathname === AGGREGATE_PATH) {
    const input = parseAggregation(parsed);
    if (!input) {
      sendJson(res, 400, { error: 'Invalid DP federated aggregation payload' });
      return true;
    }
    sendJson(res, 200, { success: true, result: aggregateDpCausalGradients(input) });
    return true;
  }

  const input = parseShrinkage(parsed);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid Hierarchical-Bayes shrinkage payload' });
    return true;
  }
  sendJson(res, 200, { success: true, result: shrinkPersonalScmWithPrior(input) });
  return true;
}
