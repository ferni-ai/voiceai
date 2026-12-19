/**
 * Frontier Bi-Temporal Memory Supersession Route:
 * - POST /api/bth/:userId/bitemporal-memory — upsert contradicting/reinforcing
 *   facts with explicit validFrom/validTo intervals and run point-in-time `asOfMs`
 *   provenance-weighted retrieval.
 *
 * Mounted inside `handleBTHIntelligenceRoutes` after verified auth & userId check.
 *
 * @module servers/api/routes/frontier-bitemporal-memory
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  queryBiTemporalFacts,
  upsertBiTemporalFact,
  type BiTemporalFact,
  type BiTemporalQuery,
  type FactProvenance,
  type IncomingFactInput,
} from '../../../memory/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_PROVENANCE: ReadonlySet<string> = new Set<FactProvenance>([
  'user_explicit',
  'tool_verified',
  'inferred',
  'imported',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseFact(v: unknown): BiTemporalFact | null {
  if (!isPlainObj(v)) return null;
  if (
    typeof v.factId !== 'string' ||
    typeof v.entity !== 'string' ||
    typeof v.attribute !== 'string' ||
    typeof v.value !== 'string' ||
    typeof v.provenance !== 'string' ||
    !VALID_PROVENANCE.has(v.provenance) ||
    !isFiniteNum(v.confidence) ||
    !isFiniteNum(v.validFromMs) ||
    (v.validToMs !== null && !isFiniteNum(v.validToMs)) ||
    !isFiniteNum(v.recordedAtMs)
  ) {
    return null;
  }
  return {
    factId: v.factId,
    entity: v.entity,
    attribute: v.attribute,
    value: v.value,
    provenance: v.provenance as FactProvenance,
    confidence: v.confidence,
    validFromMs: v.validFromMs,
    validToMs: v.validToMs,
    recordedAtMs: v.recordedAtMs,
    ...(typeof v.supersededBy === 'string' ? { supersededBy: v.supersededBy } : {}),
  };
}

function parseIncoming(v: unknown): IncomingFactInput | null {
  if (!isPlainObj(v)) return null;
  if (
    typeof v.factId !== 'string' ||
    typeof v.entity !== 'string' ||
    typeof v.attribute !== 'string' ||
    typeof v.value !== 'string' ||
    typeof v.provenance !== 'string' ||
    !VALID_PROVENANCE.has(v.provenance) ||
    !isFiniteNum(v.confidence) ||
    !isFiniteNum(v.validFromMs) ||
    !isFiniteNum(v.recordedAtMs)
  ) {
    return null;
  }
  return {
    factId: v.factId,
    entity: v.entity,
    attribute: v.attribute,
    value: v.value,
    provenance: v.provenance as FactProvenance,
    confidence: v.confidence,
    validFromMs: v.validFromMs,
    recordedAtMs: v.recordedAtMs,
  };
}

function parseQuery(v: unknown): BiTemporalQuery | null {
  if (!isPlainObj(v)) return null;
  if (typeof v.text !== 'string' || !isFiniteNum(v.asOfMs)) return null;
  return {
    text: v.text,
    asOfMs: v.asOfMs,
    ...(typeof v.entity === 'string' ? { entity: v.entity } : {}),
    ...(isFiniteNum(v.limit) ? { limit: v.limit } : {}),
  };
}

export async function handleFrontierBiTemporalMemoryRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string
): Promise<boolean> {
  if (subPath !== 'bitemporal-memory') return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (!isPlainObj(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const rawLedger = parsed.ledger === undefined ? [] : parsed.ledger;
  if (!Array.isArray(rawLedger)) {
    sendJson(res, 400, { error: 'ledger must be an array' });
    return true;
  }
  const ledger: BiTemporalFact[] = [];
  for (const item of rawLedger) {
    const f = parseFact(item);
    if (!f) {
      sendJson(res, 400, { error: 'Invalid ledger fact entry' });
      return true;
    }
    ledger.push(f);
  }
  let activeLedger: readonly BiTemporalFact[] = ledger;
  let upsertResult: ReturnType<typeof upsertBiTemporalFact> | undefined;
  if (parsed.incoming !== undefined) {
    const incoming = parseIncoming(parsed.incoming);
    if (!incoming) {
      sendJson(res, 400, { error: 'Invalid incoming fact payload' });
      return true;
    }
    upsertResult = upsertBiTemporalFact(activeLedger, incoming);
    activeLedger = upsertResult.facts;
  }
  let results: ReturnType<typeof queryBiTemporalFacts> | undefined;
  if (parsed.query !== undefined) {
    const query = parseQuery(parsed.query);
    if (!query) {
      sendJson(res, 400, { error: 'Invalid bi-temporal query payload' });
      return true;
    }
    results = queryBiTemporalFacts(activeLedger, query);
  }
  sendJson(res, 200, {
    success: true,
    ...(upsertResult ? { upsert: upsertResult } : {}),
    ...(results ? { results } : {}),
  });
  return true;
}
