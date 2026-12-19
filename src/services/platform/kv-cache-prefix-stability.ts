/**
 * KV-Cache Prefix Stability & Cache-Hit Optimizer.
 *
 * Evaluates prompt section layout across consecutive conversation turns to measure
 * contiguous prefix stability for Vertex / LLM context caching (target >= 85% reuse),
 * pinpoint dynamic sections mutating inside the static prefix, and recommend a
 * canonical static-prefix -> user-profile-prefix -> per-turn-delta ordering.
 *
 * @module services/platform/kv-cache-prefix-stability
 */

import { createHash } from 'node:crypto';

export type PromptSectionTier = 'static_system' | 'user_profile' | 'turn_delta';

export interface PromptSectionSnapshot {
  readonly id: string;
  readonly tier: PromptSectionTier;
  readonly tokenCount: number;
  readonly content: string;
}

export interface KvCacheStabilityConfig {
  readonly targetCacheHitRatio: number;
  readonly minCacheablePrefixTokens: number;
}

export const DEFAULT_KV_CACHE_STABILITY_CONFIG: KvCacheStabilityConfig = {
  targetCacheHitRatio: 0.85,
  minCacheablePrefixTokens: 1024,
};

interface SectionMutationFinding {
  readonly sectionId: string;
  readonly tier: PromptSectionTier;
  readonly tokenCount: number;
  readonly reason: 'mutated_in_prefix' | 'tier_order_inversion' | 'dynamic_marker_in_static';
  readonly remediation: string;
}

export interface KvCacheStabilityReport {
  readonly status: 'optimal' | 'degraded' | 'cache_busted';
  readonly totalTokens: number;
  readonly stablePrefixTokens: number;
  readonly estimatedCacheHitRatio: number;
  readonly targetCacheHitRatio: number;
  readonly eligibleForContextCache: boolean;
  readonly findings: readonly SectionMutationFinding[];
  readonly recommendedOrder: readonly string[];
}

const TIER_RANK: Record<PromptSectionTier, number> = {
  static_system: 0,
  user_profile: 1,
  turn_delta: 2,
};

const VOLATILE_TIMESTAMP_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const VOLATILE_CLOCK_RE = /\bcurrent time\b|\bseconds ago\b|\bturn #\d+\b/i;

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

function clampTokens(tokens: number): number {
  return Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens) : 0;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function detectFindings(
  previousTurn: readonly PromptSectionSnapshot[],
  currentTurn: readonly PromptSectionSnapshot[]
): { stablePrefixTokens: number; findings: SectionMutationFinding[] } {
  const findings: SectionMutationFinding[] = [];
  let stablePrefixTokens = 0;
  let prefixIntact = true;
  let highestTierSeen = 0;

  for (const [i, cur] of currentTurn.entries()) {
    const tokens = clampTokens(cur.tokenCount);
    const prev = previousTurn[i];
    const rank = TIER_RANK[cur.tier];

    if (rank < highestTierSeen) {
      findings.push({
        sectionId: cur.id,
        tier: cur.tier,
        tokenCount: tokens,
        reason: 'tier_order_inversion',
        remediation: `Move ${cur.tier} section "${cur.id}" ahead of higher-volatility tiers so static prefixes remain contiguous.`,
      });
    } else {
      highestTierSeen = rank;
    }

    if (
      cur.tier === 'static_system' &&
      (VOLATILE_TIMESTAMP_RE.test(cur.content) || VOLATILE_CLOCK_RE.test(cur.content))
    ) {
      findings.push({
        sectionId: cur.id,
        tier: cur.tier,
        tokenCount: tokens,
        reason: 'dynamic_marker_in_static',
        remediation: `Strip wall-clock or per-turn counters from static section "${cur.id}" and emit them in turn_delta.`,
      });
    }

    const sameAsPrev =
      prev !== undefined &&
      prev.id === cur.id &&
      hashContent(prev.content) === hashContent(cur.content);

    if (prefixIntact && sameAsPrev) {
      stablePrefixTokens += tokens;
    } else {
      if (prefixIntact && cur.tier !== 'turn_delta') {
        findings.push({
          sectionId: cur.id,
          tier: cur.tier,
          tokenCount: tokens,
          reason: 'mutated_in_prefix',
          remediation: `Stabilize "${cur.id}" across turns or demote its volatile fields into turn_delta to prevent KV-cache invalidation.`,
        });
      }
      prefixIntact = false;
    }
  }

  return { stablePrefixTokens, findings };
}

export function evaluateKvCachePrefixStability(
  previousTurn: readonly PromptSectionSnapshot[],
  currentTurn: readonly PromptSectionSnapshot[],
  config: KvCacheStabilityConfig = DEFAULT_KV_CACHE_STABILITY_CONFIG
): KvCacheStabilityReport {
  const totalTokens = currentTurn.reduce((sum, s) => sum + clampTokens(s.tokenCount), 0);
  const { stablePrefixTokens, findings } = detectFindings(previousTurn, currentTurn);
  const ratio = totalTokens > 0 ? round4(stablePrefixTokens / totalTokens) : 0;
  const eligibleForContextCache = stablePrefixTokens >= config.minCacheablePrefixTokens;

  let status: KvCacheStabilityReport['status'] = 'optimal';
  if (!eligibleForContextCache || ratio < config.targetCacheHitRatio * 0.65) {
    status = 'cache_busted';
  } else if (ratio < config.targetCacheHitRatio || findings.length > 0) {
    status = 'degraded';
  }

  const recommendedOrder = [...currentTurn]
    .sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier])
    .map((section) => section.id);

  return {
    status,
    totalTokens,
    stablePrefixTokens,
    estimatedCacheHitRatio: ratio,
    targetCacheHitRatio: config.targetCacheHitRatio,
    eligibleForContextCache,
    findings,
    recommendedOrder,
  };
}
