/**
 * Beyond-2030 B5 API Route (mounted in `frontier-prosody.ts` behind Firebase auth):
 * - POST /api/ambient-mode/value-drift
 *
 * Bounded via `parseJsonBodySafe` and flag-gated behind `BEYOND2030_VALUE_DRIFT`.
 * @module servers/api/routes/beyond2030-value-drift
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateReflectiveValueDrift,
  type ValueDriftInput,
} from '../../../services/beyond-2030/reflective-value-drift.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/ambient-mode/value-drift';
const SAFE_DOMAIN_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const isNonNegNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10000;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseVector(raw: unknown, domains: readonly string[]): Record<string, number> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const out: Record<string, number> = {};
  let sum = 0;
  for (const dom of domains) {
    if (!isNonNegNum(rec[dom])) return null;
    out[dom] = rec[dom];
    sum += rec[dom];
  }
  return sum > 0 ? out : null;
}

function parseInput(body: Record<string, unknown>): ValueDriftInput | null {
  if (
    !Array.isArray(body.domains) ||
    body.domains.length < 2 ||
    body.domains.length > 10 ||
    !body.domains.every((d): d is string => typeof d === 'string' && SAFE_DOMAIN_RE.test(d)) ||
    new Set(body.domains).size !== body.domains.length
  ) {
    return null;
  }
  if (
    typeof body.sampleCount !== 'number' ||
    !Number.isInteger(body.sampleCount) ||
    body.sampleCount < 5 ||
    body.sampleCount > 10000
  ) {
    return null;
  }
  const statedWeights = parseVector(body.statedWeights, body.domains);
  const revealedTimeShares = parseVector(body.revealedTimeShares, body.domains);
  const experiencedFulfillmentScores = parseVector(body.experiencedFulfillmentScores, body.domains);
  if (!statedWeights || !revealedTimeShares || !experiencedFulfillmentScores) return null;
  return {
    domains: body.domains,
    statedWeights,
    revealedTimeShares,
    experiencedFulfillmentScores,
    sampleCount: body.sampleCount,
  };
}

export async function handleBeyond2030ValueDriftRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('BEYOND2030_VALUE_DRIFT')) return false;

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
    sendJson(res, 400, { error: 'Invalid reflective value-drift payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: evaluateReflectiveValueDrift(input) });
  return true;
}
