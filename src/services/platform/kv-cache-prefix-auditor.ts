/**
 * KV-Cache-First Prefix Stability & Hit-Rate Auditor
 *
 * Pure deterministic prompt-assembly auditor that compares turn-over-turn
 * prompt segments (static system prefix, user-profile prefix, and per-turn
 * dynamic delta) to detect prefix mutations, volatile timestamps/UUIDs inside
 * cacheable prefixes, and project Vertex context-cache hit rates (>85% target).
 *
 * @module services/platform/kv-cache-prefix-auditor
 */

export interface PromptTurnSnapshot {
  turnIndex: number;
  staticSystemPrefix: string;
  userProfilePrefix: string;
  perTurnDelta: string;
}

export interface KvCacheAuditInput {
  sessionId: string;
  turns: PromptTurnSnapshot[];
  targetHitRate?: number;
  maxDeltaShare?: number;
}

interface PrefixDriftViolation {
  turnIndex: number;
  segment: 'static_system' | 'user_profile';
  kind: 'prefix_mutated' | 'volatile_timestamp_in_prefix' | 'volatile_uuid_in_prefix';
  detail: string;
}

interface TurnCacheProjection {
  turnIndex: number;
  cacheableTokens: number;
  deltaTokens: number;
  cachedPrefixTokens: number;
  turnHitRate: number;
  prefixStable: boolean;
}

interface KvCacheAuditReport {
  sessionId: string;
  status: 'optimal' | 'cache_thrashing' | 'delta_bloated' | 'empty';
  turnCount: number;
  overallHitRate: number;
  targetHitRate: number;
  prefixStabilityRate: number;
  averageDeltaShare: number;
  estimatedSavedTokens: number;
  violations: PrefixDriftViolation[];
  projections: TurnCacheProjection[];
}

const ISO_TS_REGEX = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/;
const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

const round4 = (v: number): number => Math.round(v * 10000) / 10000;
const estimateTokens = (text: string): number =>
  text.length === 0 ? 0 : Math.ceil(text.length / 4);

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a.charCodeAt(i) === b.charCodeAt(i)) {
    i += 1;
  }
  return i;
}

function scanVolatilePatterns(
  turnIndex: number,
  segment: 'static_system' | 'user_profile',
  text: string,
  violations: PrefixDriftViolation[]
): void {
  if (ISO_TS_REGEX.test(text)) {
    violations.push({
      turnIndex,
      segment,
      kind: 'volatile_timestamp_in_prefix',
      detail: `ISO timestamp detected in ${segment} prefix; move time context into per-turn delta`,
    });
  }
  if (UUID_REGEX.test(text)) {
    violations.push({
      turnIndex,
      segment,
      kind: 'volatile_uuid_in_prefix',
      detail: `Per-request UUID detected in ${segment} prefix; breaks KV-cache reuse`,
    });
  }
}

function checkSegmentMutations(
  prev: PromptTurnSnapshot,
  curr: PromptTurnSnapshot,
  violations: PrefixDriftViolation[]
): { cachedChars: number; stable: boolean } {
  const prevPrefix = `${prev.staticSystemPrefix}\n${prev.userProfilePrefix}`;
  const currPrefix = `${curr.staticSystemPrefix}\n${curr.userProfilePrefix}`;
  const sharedChars = commonPrefixLength(prevPrefix, currPrefix);
  let stable = true;

  if (prev.staticSystemPrefix !== curr.staticSystemPrefix) {
    stable = false;
    violations.push({
      turnIndex: curr.turnIndex,
      segment: 'static_system',
      kind: 'prefix_mutated',
      detail: `Static system prefix diverged at char ${commonPrefixLength(prev.staticSystemPrefix, curr.staticSystemPrefix)}`,
    });
  }

  if (prev.userProfilePrefix !== curr.userProfilePrefix) {
    stable = false;
    violations.push({
      turnIndex: curr.turnIndex,
      segment: 'user_profile',
      kind: 'prefix_mutated',
      detail: `User profile prefix diverged at char ${commonPrefixLength(prev.userProfilePrefix, curr.userProfilePrefix)}`,
    });
  }

  return { cachedChars: sharedChars, stable };
}

function emptyReport(sessionId: string, targetHitRate: number): KvCacheAuditReport {
  return {
    sessionId,
    status: 'empty',
    turnCount: 0,
    overallHitRate: 0,
    targetHitRate,
    prefixStabilityRate: 1,
    averageDeltaShare: 0,
    estimatedSavedTokens: 0,
    violations: [],
    projections: [],
  };
}

export function auditKvCachePrefixStability(input: KvCacheAuditInput): KvCacheAuditReport {
  const targetHitRate = input.targetHitRate ?? 0.85;
  const maxDeltaShare = input.maxDeltaShare ?? 0.2;

  if (input.turns.length === 0) return emptyReport(input.sessionId, targetHitRate);

  const ordered = [...input.turns].sort((a, b) => a.turnIndex - b.turnIndex);
  const violations: PrefixDriftViolation[] = [];
  const projections: TurnCacheProjection[] = [];

  let totalWarmTokens = 0;
  let totalCachedTokens = 0;
  let stableTransitions = 0;
  let deltaShareSum = 0;

  for (let i = 0; i < ordered.length; i++) {
    const curr = ordered[i];
    if (i === 0) {
      scanVolatilePatterns(curr.turnIndex, 'static_system', curr.staticSystemPrefix, violations);
      scanVolatilePatterns(curr.turnIndex, 'user_profile', curr.userProfilePrefix, violations);
    }

    const prefixLen = curr.staticSystemPrefix.length + curr.userProfilePrefix.length + 1;
    const cacheableTokens =
      estimateTokens(curr.staticSystemPrefix) + estimateTokens(curr.userProfilePrefix);
    const deltaTokens = estimateTokens(curr.perTurnDelta);
    const totalTokens = Math.max(1, cacheableTokens + deltaTokens);
    deltaShareSum += deltaTokens / totalTokens;

    if (i === 0) {
      projections.push({
        turnIndex: curr.turnIndex,
        cacheableTokens,
        deltaTokens,
        cachedPrefixTokens: 0,
        turnHitRate: 0,
        prefixStable: true,
      });
      continue;
    }

    const { cachedChars, stable } = checkSegmentMutations(ordered[i - 1], curr, violations);
    if (stable) stableTransitions += 1;

    const cachedRatio = prefixLen > 0 ? Math.min(1, cachedChars / prefixLen) : 0;
    const cachedPrefixTokens = Math.round(cacheableTokens * cachedRatio);
    const turnHitRate = round4(cachedPrefixTokens / totalTokens);

    totalWarmTokens += totalTokens;
    totalCachedTokens += cachedPrefixTokens;

    projections.push({
      turnIndex: curr.turnIndex,
      cacheableTokens,
      deltaTokens,
      cachedPrefixTokens,
      turnHitRate,
      prefixStable: stable,
    });
  }

  const transitions = Math.max(1, ordered.length - 1);
  const overallHitRate = totalWarmTokens > 0 ? round4(totalCachedTokens / totalWarmTokens) : 1;
  const prefixStabilityRate = ordered.length <= 1 ? 1 : round4(stableTransitions / transitions);
  const averageDeltaShare = round4(deltaShareSum / ordered.length);

  const status =
    overallHitRate < targetHitRate || violations.length > 0
      ? 'cache_thrashing'
      : averageDeltaShare > maxDeltaShare
        ? 'delta_bloated'
        : 'optimal';

  return {
    sessionId: input.sessionId,
    status,
    turnCount: ordered.length,
    overallHitRate,
    targetHitRate,
    prefixStabilityRate,
    averageDeltaShare,
    estimatedSavedTokens: totalCachedTokens,
    violations,
    projections,
  };
}
