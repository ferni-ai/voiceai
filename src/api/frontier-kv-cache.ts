/**
 * Frontier KV-Prefix Cache Stability Audit Endpoint
 *
 * Mounted on POST /api/user-events/kv-cache-audit inside user-events-routes.ts.
 *
 * @module api/frontier-kv-cache
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditKvPrefixCacheStability,
  type KvCacheAuditOptions,
  type PromptTurnSnapshot,
} from '../observability/kv-prefix-cache-auditor.js';
import { sendError, sendJSON } from './helpers.js';

const MAX_BODY_BYTES = 65_536;

async function readBoundedJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 64KB limit'));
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

function parseTurnSnapshot(entry: unknown): PromptTurnSnapshot | null {
  if (entry === null || typeof entry !== 'object') return null;
  const item = entry as Record<string, unknown>;
  if (
    typeof item.turnIndex !== 'number' ||
    typeof item.staticPrefix !== 'string' ||
    typeof item.turnDelta !== 'string'
  ) {
    return null;
  }

  return {
    turnIndex: item.turnIndex,
    staticPrefix: item.staticPrefix,
    userProfilePrefix:
      typeof item.userProfilePrefix === 'string' ? item.userProfilePrefix : undefined,
    turnDelta: item.turnDelta,
  };
}

function parsePayload(
  body: unknown
): { turns: PromptTurnSnapshot[]; options: KvCacheAuditOptions } | null {
  if (body === null || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  if (!Array.isArray(obj.turns)) return null;

  const turns: PromptTurnSnapshot[] = [];
  for (const entry of obj.turns) {
    const parsed = parseTurnSnapshot(entry);
    if (!parsed) return null;
    turns.push(parsed);
  }

  return {
    turns,
    options: {
      targetHitRate: typeof obj.targetHitRate === 'number' ? obj.targetHitRate : undefined,
      charsPerToken: typeof obj.charsPerToken === 'number' ? obj.charsPerToken : undefined,
    },
  };
}

export async function handleKvPrefixCacheAudit(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  try {
    const body = await readBoundedJson(req);
    const parsed = parsePayload(body);
    if (!parsed) {
      sendError(
        res,
        'Invalid payload: require turns[] with turnIndex, staticPrefix, turnDelta',
        400
      );
      return true;
    }

    const report = auditKvPrefixCacheStability(parsed.turns, parsed.options);
    sendJSON(res, report, 200);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request payload';
    sendError(res, message, 400);
    return true;
  }
}
