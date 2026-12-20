/**
 * Frontier Bi-Temporal Memory Consistency Audit Endpoint
 *
 * Mounted on POST /api/life-context/bitemporal-audit inside life-context-routes.ts.
 *
 * @module api/frontier-bitemporal-memory
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditBiTemporalMemoryGraph,
  type BiTemporalFactInput,
} from '../diagnostics/bitemporal-memory-auditor.js';
import { sendError, sendJSON } from './helpers.js';

const MAX_BODY_BYTES = 32_768;

async function readBoundedJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 32KB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw.length > 0 ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });

    req.on('error', () => reject(new Error('Failed to read request body')));
  });
}

function optStringOrNull(value: unknown): string | null | undefined {
  if (typeof value === 'string') return value;
  if (value === null) return null;
  return undefined;
}

function parseFact(entry: unknown): BiTemporalFactInput | null {
  if (entry === null || typeof entry !== 'object') return null;
  const item = entry as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    typeof item.entity !== 'string' ||
    typeof item.attribute !== 'string' ||
    typeof item.value !== 'string' ||
    typeof item.validFrom !== 'string' ||
    typeof item.ingestedAt !== 'string'
  ) {
    return null;
  }

  return {
    id: item.id,
    entity: item.entity,
    attribute: item.attribute,
    value: item.value,
    validFrom: item.validFrom,
    validTo: optStringOrNull(item.validTo),
    ingestedAt: item.ingestedAt,
    supersededBy: optStringOrNull(item.supersededBy),
    provenanceSource: typeof item.provenanceSource === 'string' ? item.provenanceSource : undefined,
    confidence: typeof item.confidence === 'number' ? item.confidence : undefined,
  };
}

function parseFactsPayload(body: unknown): BiTemporalFactInput[] | null {
  if (body === null || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  if (!Array.isArray(obj.facts)) return null;

  const facts: BiTemporalFactInput[] = [];
  for (const entry of obj.facts) {
    const parsed = parseFact(entry);
    if (!parsed) return null;
    facts.push(parsed);
  }
  return facts;
}

export async function handleBiTemporalMemoryAudit(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  try {
    const body = await readBoundedJson(req);
    const facts = parseFactsPayload(body);
    if (!facts) {
      sendError(
        res,
        'Invalid payload: require facts[] with id, entity, attribute, value, validFrom, ingestedAt',
        400
      );
      return true;
    }

    const report = auditBiTemporalMemoryGraph(facts);
    sendJSON(res, report, 200);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request payload';
    sendError(res, message, 400);
    return true;
  }
}
