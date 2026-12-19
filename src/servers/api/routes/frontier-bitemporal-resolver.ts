/**
 * Admin route handler for Bi-Temporal Memory Contradiction & Supersession resolution.
 *
 * Route: POST /api/analytics/bitemporal-resolve
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  resolveBiTemporalBeliefs,
  type BiTemporalClaim,
} from '../../../services/platform/bitemporal-belief-resolver.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  return typeof val === 'string' && val.trim() !== '' ? val.trim() : null;
}

function readFiniteNum(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseClaim(raw: unknown): BiTemporalClaim | null {
  if (!isRecord(raw)) return null;
  const claimId = readNonEmptyString(raw, 'claimId');
  const subjectId = readNonEmptyString(raw, 'subjectId');
  const predicate = readNonEmptyString(raw, 'predicate');
  const value = readNonEmptyString(raw, 'value');
  const sourceId = readNonEmptyString(raw, 'sourceId');
  const validFromMs = readFiniteNum(raw, 'validFromMs');
  const recordedAtMs = readFiniteNum(raw, 'recordedAtMs');
  const confidence = readFiniteNum(raw, 'confidence');
  if (
    claimId === null ||
    subjectId === null ||
    predicate === null ||
    value === null ||
    sourceId === null ||
    validFromMs === null ||
    recordedAtMs === null ||
    confidence === null
  ) {
    return null;
  }
  const validToRaw = raw.validToMs;
  const validToMs =
    validToRaw === null || validToRaw === undefined
      ? null
      : typeof validToRaw === 'number' && Number.isFinite(validToRaw)
        ? validToRaw
        : null;
  return {
    claimId,
    subjectId,
    predicate,
    value,
    validFromMs,
    validToMs,
    recordedAtMs,
    confidence,
    sourceId,
  };
}

export async function handleFrontierBiTemporalResolveRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body) || !Array.isArray(body.claims)) {
    sendError(res, 'Request body must include a claims array', 400);
    return;
  }

  const parsed = body.claims.map(parseClaim).filter((c): c is BiTemporalClaim => c !== null);
  if (parsed.length !== body.claims.length) {
    sendError(res, 'Every claim must include valid bi-temporal fields and provenance', 400);
    return;
  }

  const now = Date.now();
  const asOfValidMs = readFiniteNum(body, 'asOfValidMs') ?? now;
  const asOfTxMs = readFiniteNum(body, 'asOfTxMs') ?? now;

  const report = resolveBiTemporalBeliefs(parsed, { asOfValidMs, asOfTxMs });
  sendJSON(res, report);
}
