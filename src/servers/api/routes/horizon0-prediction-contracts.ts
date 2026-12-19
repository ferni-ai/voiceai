/**
 * Horizon-Zero H2 API Route (mounted synchronously in `frontier-coaching.ts`):
 * - POST /api/frontier/coaching/prediction-contracts
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_PREDICTION_CONTRACTS` (default `off`).
 * @module servers/api/routes/horizon0-prediction-contracts
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  auditPredictionContracts,
  type AdvicePredictionContract,
  type PredictionContractAuditInput,
} from '../../../services/horizon-zero/prediction-contracts.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/frontier/coaching/prediction-contracts';
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIso = (v: unknown): v is string =>
  typeof v === 'string' && ISO_RE.test(v) && Number.isFinite(Date.parse(v));

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseContract(raw: unknown): AdvicePredictionContract | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    !SAFE_ID_RE.test(r.id) ||
    typeof r.domain !== 'string' ||
    !SAFE_ID_RE.test(r.domain) ||
    !isNum(r.predictedProb) ||
    r.predictedProb < 0 ||
    r.predictedProb > 1 ||
    !isNum(r.expectedDelta) ||
    Math.abs(r.expectedDelta) > 100 ||
    !isIso(r.verifyAtIso)
  ) {
    return null;
  }
  if (r.realizedOutcome !== undefined && r.realizedOutcome !== 0 && r.realizedOutcome !== 1) {
    return null;
  }
  if (
    r.realizedDelta !== undefined &&
    (!isNum(r.realizedDelta) || Math.abs(r.realizedDelta) > 100)
  ) {
    return null;
  }
  return {
    id: r.id,
    domain: r.domain,
    predictedProb: r.predictedProb,
    expectedDelta: r.expectedDelta,
    verifyAtIso: r.verifyAtIso,
    ...(r.realizedOutcome !== undefined ? { realizedOutcome: r.realizedOutcome } : {}),
    ...(r.realizedDelta !== undefined ? { realizedDelta: r.realizedDelta } : {}),
  };
}

function parseInput(body: Record<string, unknown>): PredictionContractAuditInput | null {
  if (!isIso(body.nowIso)) return null;
  if (!Array.isArray(body.contracts) || body.contracts.length < 1 || body.contracts.length > 100) {
    return null;
  }
  const contracts: AdvicePredictionContract[] = [];
  const seen = new Set<string>();
  for (const item of body.contracts) {
    const parsed = parseContract(item);
    if (!parsed || seen.has(parsed.id)) return null;
    seen.add(parsed.id);
    contracts.push(parsed);
  }
  return { contracts, nowIso: body.nowIso };
}

export async function handleHorizon0PredictionContractsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_PREDICTION_CONTRACTS')) return false;

  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid prediction contracts payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: auditPredictionContracts(input) });
  return true;
}
