/**
 * KV-Cache-First Prefix Stability & Context-Cache Hit-Rate Planner.
 *
 * Pure, deterministic prompt partitioner enforcing prefix-stable caching:
 * - Splits prompt segments into `static_system`, `user_profile`, and `turn_delta`.
 * - Detects volatile cache-busting patterns (timestamps, UUIDs, turn counters) inside cached tiers.
 * - Computes SHA-256 prefix fingerprints, cache-hit tier vs prior turn, and Vertex token savings.
 */

import { createHash } from 'crypto';

export type CacheTier = 'static_system' | 'user_profile' | 'turn_delta';

export interface PromptSegment {
  readonly id: string;
  readonly tier: CacheTier;
  readonly content: string;
  readonly tokenCount?: number;
}

export interface KvCachePlannerPolicy {
  readonly targetHitRate: number;
  readonly cachedTokenDiscount: number;
  readonly maxTurnDeltaTokens: number;
  readonly previousStaticHash?: string;
  readonly previousUserHash?: string;
}

interface CacheVolatilityWarning {
  readonly segmentId: string;
  readonly tier: CacheTier;
  readonly reason: string;
}

export interface KvCachePlanReport {
  readonly staticPrefixHash: string;
  readonly userPrefixHash: string;
  readonly staticTokens: number;
  readonly userProfileTokens: number;
  readonly turnDeltaTokens: number;
  readonly totalTokens: number;
  readonly cachedTokens: number;
  readonly estimatedHitRate: number;
  readonly estimatedCostReduction: number;
  readonly hitTier: 'full_user_prefix_hit' | 'static_prefix_hit' | 'cache_miss';
  readonly meetsTargetHitRate: boolean;
  readonly turnDeltaWithinBudget: boolean;
  readonly volatilityWarnings: readonly CacheVolatilityWarning[];
}

const ISO_TIMESTAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const EPOCH_MS_RE = /\b1[6-9]\d{11}\b/;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function estimateTokens(segment: PromptSegment): number {
  if (segment.tokenCount !== undefined && Number.isFinite(segment.tokenCount)) {
    return Math.max(0, Math.round(segment.tokenCount));
  }
  const trimmed = segment.content.trim();
  if (trimmed === '') return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function sha256Hex(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(part);
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

function inspectSegmentVolatility(segment: PromptSegment): CacheVolatilityWarning[] {
  if (segment.tier === 'turn_delta') return [];
  const warnings: CacheVolatilityWarning[] = [];
  if (ISO_TIMESTAMP_RE.test(segment.content)) {
    warnings.push({
      segmentId: segment.id,
      tier: segment.tier,
      reason: 'iso_timestamp_in_cached_prefix',
    });
  }
  if (UUID_RE.test(segment.content)) {
    warnings.push({
      segmentId: segment.id,
      tier: segment.tier,
      reason: 'uuid_in_cached_prefix',
    });
  }
  if (EPOCH_MS_RE.test(segment.content)) {
    warnings.push({
      segmentId: segment.id,
      tier: segment.tier,
      reason: 'epoch_millis_in_cached_prefix',
    });
  }
  return warnings;
}

/**
 * Plans KV-cache-stable prompt tiers, checks prefix volatility, and calculates
 * context-cache hit rate and token-cost savings against the previous turn.
 */
export function planKvCachePrefixes(
  segments: readonly PromptSegment[],
  policy: KvCachePlannerPolicy
): KvCachePlanReport {
  const staticSegs = segments.filter((s) => s.tier === 'static_system');
  const userSegs = segments.filter((s) => s.tier === 'user_profile');
  const deltaSegs = segments.filter((s) => s.tier === 'turn_delta');

  const staticTokens = staticSegs.reduce((sum, s) => sum + estimateTokens(s), 0);
  const userProfileTokens = userSegs.reduce((sum, s) => sum + estimateTokens(s), 0);
  const turnDeltaTokens = deltaSegs.reduce((sum, s) => sum + estimateTokens(s), 0);
  const totalTokens = staticTokens + userProfileTokens + turnDeltaTokens;

  const staticPrefixHash = sha256Hex(staticSegs.map((s) => `${s.id}:${s.content}`));
  const userPrefixHash = sha256Hex([
    staticPrefixHash,
    ...userSegs.map((s) => `${s.id}:${s.content}`),
  ]);

  const volatilityWarnings = segments.flatMap(inspectSegmentVolatility);

  const staticMatched =
    policy.previousStaticHash === undefined || policy.previousStaticHash === staticPrefixHash;
  const userMatched =
    staticMatched &&
    (policy.previousUserHash === undefined || policy.previousUserHash === userPrefixHash);

  let hitTier: KvCachePlanReport['hitTier'] = 'cache_miss';
  let cachedTokens = 0;
  if (userMatched && staticTokens + userProfileTokens > 0) {
    hitTier = 'full_user_prefix_hit';
    cachedTokens = staticTokens + userProfileTokens;
  } else if (staticMatched && staticTokens > 0) {
    hitTier = 'static_prefix_hit';
    cachedTokens = staticTokens;
  }

  const estimatedHitRate = totalTokens > 0 ? round4(cachedTokens / totalTokens) : 0;
  const discount = Math.max(0, Math.min(1, policy.cachedTokenDiscount));
  const estimatedCostReduction = round4(estimatedHitRate * discount);

  return {
    staticPrefixHash,
    userPrefixHash,
    staticTokens,
    userProfileTokens,
    turnDeltaTokens,
    totalTokens,
    cachedTokens,
    estimatedHitRate,
    estimatedCostReduction,
    hitTier,
    meetsTargetHitRate: estimatedHitRate >= policy.targetHitRate && volatilityWarnings.length === 0,
    turnDeltaWithinBudget: turnDeltaTokens <= policy.maxTurnDeltaTokens,
    volatilityWarnings,
  };
}
