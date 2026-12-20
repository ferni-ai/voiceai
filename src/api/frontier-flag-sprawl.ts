/**
 * Frontier Feature-Flag Sprawl & Graduation Audit Endpoint
 *
 * Mounted on POST /api/conversation/cost/flag-sprawl-audit inside
 * conversation-cost-routes.ts.
 *
 * @module api/frontier-flag-sprawl
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditFeatureFlagSprawl,
  type FeatureFlagAuditInput,
  type FlagSprawlAuditOptions,
} from '../observability/flag-sprawl-graduation-auditor.js';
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

function optNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function parseFlagEntry(entry: unknown): FeatureFlagAuditInput | null {
  if (entry === null || typeof entry !== 'object') return null;
  const item = entry as Record<string, unknown>;
  if (
    typeof item.name !== 'string' ||
    typeof item.enabledByDefault !== 'boolean' ||
    typeof item.rolloutPercent !== 'number' ||
    typeof item.ageDays !== 'number'
  ) {
    return null;
  }

  return {
    name: item.name,
    enabledByDefault: item.enabledByDefault,
    rolloutPercent: item.rolloutPercent,
    ageDays: item.ageDays,
    isKillSwitch: typeof item.isKillSwitch === 'boolean' ? item.isKillSwitch : undefined,
    owner: typeof item.owner === 'string' ? item.owner : undefined,
    lastEvaluatedDaysAgo: optNumber(item.lastEvaluatedDaysAgo),
  };
}

function parseFlagPayload(
  body: unknown
): { flags: FeatureFlagAuditInput[]; options: FlagSprawlAuditOptions } | null {
  if (body === null || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  if (!Array.isArray(obj.flags)) return null;

  const flags: FeatureFlagAuditInput[] = [];
  for (const entry of obj.flags) {
    const parsed = parseFlagEntry(entry);
    if (!parsed) return null;
    flags.push(parsed);
  }

  return {
    flags,
    options: {
      maxActivePerCall: optNumber(obj.maxActivePerCall),
      staleThresholdDays: optNumber(obj.staleThresholdDays),
      graduationThresholdDays: optNumber(obj.graduationThresholdDays),
    },
  };
}

export async function handleFlagSprawlAudit(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  try {
    const body = await readBoundedJson(req);
    const parsed = parseFlagPayload(body);
    if (!parsed) {
      sendError(
        res,
        'Invalid payload: require flags[] with name, enabledByDefault, rolloutPercent, ageDays',
        400
      );
      return true;
    }

    const report = auditFeatureFlagSprawl(parsed.flags, parsed.options);
    sendJSON(res, report, 200);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request payload';
    sendError(res, message, 400);
    return true;
  }
}
