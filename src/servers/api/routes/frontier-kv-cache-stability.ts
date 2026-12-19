/**
 * HTTP endpoint for KV-Cache Prefix Stability & Cache-Hit Optimizer.
 *
 * Route: POST /api/frontier/kv-cache-stability
 *
 * @module servers/api/routes/frontier-kv-cache-stability
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure KV-cache stability engine directly
import {
  DEFAULT_KV_CACHE_STABILITY_CONFIG,
  evaluateKvCachePrefixStability,
  type KvCacheStabilityConfig,
  type PromptSectionSnapshot,
  type PromptSectionTier,
} from '../../../services/platform/kv-cache-prefix-stability.js';

const KV_CACHE_STABILITY_PATH = '/api/frontier/kv-cache-stability';

const VALID_TIERS = new Set<PromptSectionTier>(['static_system', 'user_profile', 'turn_delta']);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSections(raw: unknown): PromptSectionSnapshot[] | null {
  if (!Array.isArray(raw)) return null;
  const sections: PromptSectionSnapshot[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { id, tier, tokenCount, content } = item;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      typeof tier !== 'string' ||
      !VALID_TIERS.has(tier as PromptSectionTier) ||
      typeof tokenCount !== 'number' ||
      !Number.isFinite(tokenCount) ||
      typeof content !== 'string'
    ) {
      return null;
    }
    sections.push({
      id: id.trim(),
      tier: tier as PromptSectionTier,
      tokenCount,
      content,
    });
  }
  return sections;
}

function parseConfig(raw: unknown): KvCacheStabilityConfig {
  if (!isRecord(raw)) return DEFAULT_KV_CACHE_STABILITY_CONFIG;
  return {
    targetCacheHitRatio:
      typeof raw.targetCacheHitRatio === 'number' && Number.isFinite(raw.targetCacheHitRatio)
        ? raw.targetCacheHitRatio
        : DEFAULT_KV_CACHE_STABILITY_CONFIG.targetCacheHitRatio,
    minCacheablePrefixTokens:
      typeof raw.minCacheablePrefixTokens === 'number' &&
      Number.isFinite(raw.minCacheablePrefixTokens)
        ? raw.minCacheablePrefixTokens
        : DEFAULT_KV_CACHE_STABILITY_CONFIG.minCacheablePrefixTokens,
  };
}

export async function handleFrontierKvCacheStabilityRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== KV_CACHE_STABILITY_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 32768 });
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

  const previousTurn = parseSections(body.previousTurn);
  const currentTurn = parseSections(body.currentTurn);
  if (!previousTurn || !currentTurn) {
    sendJson(res, 400, { error: 'Missing valid previousTurn and currentTurn section arrays' });
    return true;
  }

  const report = evaluateKvCachePrefixStability(
    previousTurn,
    currentTurn,
    parseConfig(body.config)
  );
  sendJson(res, 200, { report });
  return true;
}
