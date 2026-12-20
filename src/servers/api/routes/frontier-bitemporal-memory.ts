/**
 * Frontier Bi-Temporal Memory Evaluation Route:
 * - POST /api/marketing/bitemporal-memory-eval — evaluates bi-temporal fact
 *   supersession, provenance chains, point-in-time queries, and hybrid ranking.
 *
 * Mounted inside `handleMarketingRoutes` AFTER `requireAdmin`.
 *
 * @module servers/api/routes/frontier-bitemporal-memory
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  evaluateBiTemporalMemory,
  type BiTemporalFactInput,
  type BiTemporalQueryInput,
  type FactSourceKind,
} from '../../../services/platform/bitemporal-memory-engine.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_SOURCES = new Set<FactSourceKind>([
  'user_explicit',
  'user_implicit',
  'tool_verified',
  'agent_inferred',
  'imported_sync',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasValidFactPrimitives(rec: Record<string, unknown>): boolean {
  return (
    typeof rec.factId === 'string' &&
    typeof rec.entityId === 'string' &&
    typeof rec.predicate === 'string' &&
    typeof rec.value === 'string' &&
    isFiniteNumber(rec.validFromMs) &&
    isFiniteNumber(rec.recordedAtMs) &&
    isFiniteNumber(rec.confidence) &&
    typeof rec.sourceKind === 'string' &&
    VALID_SOURCES.has(rec.sourceKind as FactSourceKind)
  );
}

function parseFact(raw: unknown): BiTemporalFactInput | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!hasValidFactPrimitives(rec)) return null;

  const embedding =
    Array.isArray(rec.embedding) && rec.embedding.every((n) => isFiniteNumber(n))
      ? rec.embedding
      : undefined;

  return {
    factId: rec.factId as string,
    entityId: rec.entityId as string,
    predicate: rec.predicate as string,
    value: rec.value as string,
    validFromMs: rec.validFromMs as number,
    validToMs: isFiniteNumber(rec.validToMs) ? rec.validToMs : undefined,
    recordedAtMs: rec.recordedAtMs as number,
    confidence: rec.confidence as number,
    sourceKind: rec.sourceKind as FactSourceKind,
    sourceTurnId: typeof rec.sourceTurnId === 'string' ? rec.sourceTurnId : undefined,
    embedding,
  };
}

function parseQuery(raw: unknown): BiTemporalQueryInput | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!isFiniteNumber(rec.asOfValidMs)) return null;
  const queryEmbedding =
    Array.isArray(rec.queryEmbedding) && rec.queryEmbedding.every((n) => isFiniteNumber(n))
      ? rec.queryEmbedding
      : undefined;

  return {
    entityId: typeof rec.entityId === 'string' ? rec.entityId : undefined,
    predicate: typeof rec.predicate === 'string' ? rec.predicate : undefined,
    queryText: typeof rec.queryText === 'string' ? rec.queryText : undefined,
    queryEmbedding,
    asOfValidMs: rec.asOfValidMs,
    asOfRecordedMs: isFiniteNumber(rec.asOfRecordedMs) ? rec.asOfRecordedMs : undefined,
    includeSuperseded:
      typeof rec.includeSuperseded === 'boolean' ? rec.includeSuperseded : undefined,
    topK: isFiniteNumber(rec.topK) ? rec.topK : undefined,
  };
}

export async function handleFrontierBiTemporalMemoryRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/marketing/bitemporal-memory-eval') return false;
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
  if (!Array.isArray(body.facts) || body.facts.length > 500) {
    sendJson(res, 400, { error: 'facts must be an array of at most 500 entries' });
    return true;
  }

  const facts: BiTemporalFactInput[] = [];
  for (const rawFact of body.facts) {
    const fact = parseFact(rawFact);
    if (fact === null) {
      sendJson(res, 400, { error: 'Invalid fact entry in facts array' });
      return true;
    }
    facts.push(fact);
  }

  const query = parseQuery(body.query);
  if (query === null) {
    sendJson(res, 400, { error: 'query.asOfValidMs is required and must be finite' });
    return true;
  }

  const report = evaluateBiTemporalMemory({ facts, query });
  sendJson(res, 200, { success: true, report });
  return true;
}
