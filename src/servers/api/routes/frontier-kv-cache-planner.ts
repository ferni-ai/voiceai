/**
 * Admin route handler for KV-Cache-First Prefix Stability & Context-Cache Planning.
 *
 * Route: POST /api/analytics/kv-cache-plan
 * Caller MUST have already passed `requireAdmin`.
 */

import type { IncomingMessage, ServerResponse } from 'http';

import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  planKvCachePrefixes,
  type CacheTier,
  type KvCachePlannerPolicy,
  type PromptSegment,
} from '../../../services/platform/kv-cache-prefix-planner.js';

const VALID_TIERS = new Set<CacheTier>(['static_system', 'user_profile', 'turn_delta']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(obj: Record<string, unknown>, key: string, fallback: number): number {
  const raw = obj[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function parseSegment(raw: unknown): PromptSegment | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return null;
  if (typeof raw.tier !== 'string' || !VALID_TIERS.has(raw.tier as CacheTier)) return null;
  if (typeof raw.content !== 'string') return null;
  const tokenCount =
    typeof raw.tokenCount === 'number' && Number.isFinite(raw.tokenCount)
      ? raw.tokenCount
      : undefined;
  return {
    id: raw.id.trim(),
    tier: raw.tier as CacheTier,
    content: raw.content,
    tokenCount,
  };
}

function parsePolicy(raw: unknown): KvCachePlannerPolicy {
  const obj = isRecord(raw) ? raw : {};
  return {
    targetHitRate: readNum(obj, 'targetHitRate', 0.85),
    cachedTokenDiscount: readNum(obj, 'cachedTokenDiscount', 0.75),
    maxTurnDeltaTokens: readNum(obj, 'maxTurnDeltaTokens', 600),
    previousStaticHash:
      typeof obj.previousStaticHash === 'string' && obj.previousStaticHash.trim() !== ''
        ? obj.previousStaticHash.trim()
        : undefined,
    previousUserHash:
      typeof obj.previousUserHash === 'string' && obj.previousUserHash.trim() !== ''
        ? obj.previousUserHash.trim()
        : undefined,
  };
}

export async function handleFrontierKvCachePlanRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const body = await parseBody<Record<string, unknown>>(req);
  if (!isRecord(body) || !Array.isArray(body.segments)) {
    sendError(res, 'Request body must include a segments array', 400);
    return;
  }

  const segments = body.segments.map(parseSegment).filter((s): s is PromptSegment => s !== null);
  if (segments.length !== body.segments.length) {
    sendError(res, 'Every segment must include id, valid tier, and string content', 400);
    return;
  }

  const report = planKvCachePrefixes(segments, parsePolicy(body.policy));
  sendJSON(res, report);
}
