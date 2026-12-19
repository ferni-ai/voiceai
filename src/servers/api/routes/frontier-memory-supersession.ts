/**
 * HTTP endpoint for the Bi-Temporal Memory Contradiction & Supersession Resolver.
 *
 * Route: POST /api/v2/frontier/memory-supersession
 *
 * @module servers/api/routes/frontier-memory-supersession
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure bi-temporal resolver directly
import {
  resolveBiTemporalFacts,
  type BiTemporalFact,
  type FactProvenance,
} from '../../../services/platform/bitemporal-supersession-resolver.js';

const MEMORY_SUPERSESSION_PATH = '/api/v2/frontier/memory-supersession';

const VALID_PROVENANCE = new Set<FactProvenance>([
  'user_explicit',
  'verified_integration',
  'conversation_inferred',
  'background_import',
]);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseFactStrings(
  item: Record<string, unknown>
): Pick<BiTemporalFact, 'id' | 'subject' | 'predicate' | 'value' | 'provenance'> | null {
  const { id, subject, predicate, value, provenance } = item;
  if (
    typeof id !== 'string' ||
    typeof subject !== 'string' ||
    typeof predicate !== 'string' ||
    typeof value !== 'string' ||
    typeof provenance !== 'string' ||
    !VALID_PROVENANCE.has(provenance as FactProvenance)
  ) {
    return null;
  }
  return { id, subject, predicate, value, provenance: provenance as FactProvenance };
}

function parseFact(item: unknown): BiTemporalFact | null {
  if (!isRecord(item)) return null;
  const strings = parseFactStrings(item);
  if (!strings) return null;

  const { validFromMs, validToMs, recordedAtMs, confidence } = item;
  const validToOk = validToMs === null || isFiniteNumber(validToMs);
  if (
    !isFiniteNumber(validFromMs) ||
    !validToOk ||
    !isFiniteNumber(recordedAtMs) ||
    !isFiniteNumber(confidence)
  ) {
    return null;
  }

  return {
    ...strings,
    validFromMs,
    validToMs,
    recordedAtMs,
    confidence,
  };
}

function parseFacts(raw: unknown): BiTemporalFact[] | null {
  if (!Array.isArray(raw)) return null;
  const facts: BiTemporalFact[] = [];
  for (const item of raw) {
    const parsed = parseFact(item);
    if (!parsed) return null;
    facts.push(parsed);
  }
  return facts;
}

export async function handleFrontierMemorySupersessionRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== MEMORY_SUPERSESSION_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 65536 });
  if (!parsed) return true;

  let body: unknown;
  try {
    body = JSON.parse(parsed.body || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  if (!isRecord(body)) {
    sendJson(res, 400, { error: 'Expected JSON object payload' });
    return true;
  }

  const facts = parseFacts(body.facts);
  if (!facts) {
    sendJson(res, 400, { error: 'Missing valid facts array' });
    return true;
  }

  const asOfMs =
    typeof body.asOfMs === 'number' && Number.isFinite(body.asOfMs) ? body.asOfMs : Date.now();
  const report = resolveBiTemporalFacts(facts, asOfMs);
  sendJson(res, 200, { report });
  return true;
}
