/**
 * KV-Cache-First Prompt Prefix Stability Auditor
 *
 * Pure deterministic L1 analyzer that evaluates sequential assembled prompts
 * across voice turns for prefix stability (static system prompt + user-profile
 * prefix + compact turn delta), flags volatile cache-busting injections inside
 * the static/profile prefix, and estimates Vertex Context-Cache hit rates
 * against the >= 85% SOTA target.
 *
 * @module observability/kv-prefix-cache-auditor
 */

export interface PromptTurnSnapshot {
  turnIndex: number;
  staticPrefix: string;
  userProfilePrefix?: string;
  turnDelta: string;
}

export interface KvCacheAuditOptions {
  targetHitRate?: number;
  charsPerToken?: number;
}

interface PrefixMutationFinding {
  code: string;
  severity: 'error' | 'warning';
  turnIndex: number;
  message: string;
}

export interface KvPrefixCacheAuditReport {
  status: 'cache_optimal' | 'prefix_drift' | 'cache_busted';
  turnCount: number;
  targetHitRate: number;
  estimatedCacheHitRate: number;
  minPrefixReuseRatio: number;
  meanPrefixReuseRatio: number;
  prefixMutationCount: number;
  volatilePatternCount: number;
  estimatedWastedTokens: number;
  findings: PrefixMutationFinding[];
}

const DEFAULT_TARGET_HIT_RATE = 0.85;
const DEFAULT_CHARS_PER_TOKEN = 4;

const VOLATILE_PATTERNS: Array<{ code: string; label: string; regex: RegExp }> = [
  {
    code: 'VOLATILE_TIMESTAMP_IN_PREFIX',
    label: 'ISO timestamp',
    regex: /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?\b/,
  },
  {
    code: 'VOLATILE_UUID_IN_PREFIX',
    label: 'UUID/request token',
    regex: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i,
  },
  {
    code: 'VOLATILE_TURN_COUNTER_IN_PREFIX',
    label: 'turn counter',
    regex: /\bturn(?:_|\s+)(?:id|index|num|number|count)\s*[:=#]\s*\d+\b/i,
  },
];

function assembleCacheablePrefix(turn: PromptTurnSnapshot): string {
  const profile = turn.userProfilePrefix ?? '';
  return profile.length > 0 ? `${turn.staticPrefix}\n${profile}` : turn.staticPrefix;
}

function longestCommonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let idx = 0;
  while (idx < limit && a.charCodeAt(idx) === b.charCodeAt(idx)) {
    idx += 1;
  }
  return idx;
}

function scanVolatilePatterns(
  turn: PromptTurnSnapshot,
  prefix: string,
  findings: PrefixMutationFinding[]
): number {
  let count = 0;
  for (const rule of VOLATILE_PATTERNS) {
    if (rule.regex.test(prefix)) {
      count += 1;
      findings.push({
        code: rule.code,
        severity: 'error',
        turnIndex: turn.turnIndex,
        message: `Turn ${turn.turnIndex} injects a volatile ${rule.label} inside the cacheable prefix.`,
      });
    }
  }
  return count;
}

function compareConsecutiveTurns(
  turns: PromptTurnSnapshot[],
  charsPerToken: number,
  findings: PrefixMutationFinding[]
): {
  reuseRatios: number[];
  mutationCount: number;
  wastedTokens: number;
} {
  const reuseRatios: number[] = [];
  let mutationCount = 0;
  let wastedTokens = 0;

  for (let i = 1; i < turns.length; i += 1) {
    const prev = turns[i - 1];
    const curr = turns[i];
    const prevPrefix = assembleCacheablePrefix(prev);
    const currPrefix = assembleCacheablePrefix(curr);
    const currFullLength = currPrefix.length + curr.turnDelta.length;

    const lcp = longestCommonPrefixLength(prevPrefix, currPrefix);
    const ratio = currFullLength === 0 ? 1 : lcp / currFullLength;
    reuseRatios.push(ratio);

    if (prevPrefix !== currPrefix) {
      mutationCount += 1;
      const bustedChars = Math.max(0, currPrefix.length - lcp);
      wastedTokens += Math.ceil(bustedChars / charsPerToken);
      findings.push({
        code: 'CACHEABLE_PREFIX_MUTATED',
        severity: bustedChars > currPrefix.length * 0.2 ? 'error' : 'warning',
        turnIndex: curr.turnIndex,
        message: `Turn ${curr.turnIndex} mutated cacheable prefix at char offset ${lcp} (${bustedChars} invalidated chars).`,
      });
    }
  }

  return { reuseRatios, mutationCount, wastedTokens };
}

function resolveCacheStatus(
  estimatedHitRate: number,
  targetHitRate: number,
  volatileCount: number,
  mutationCount: number
): KvPrefixCacheAuditReport['status'] {
  if (estimatedHitRate < targetHitRate * 0.75 || volatileCount > 0) {
    return 'cache_busted';
  }
  if (estimatedHitRate < targetHitRate || mutationCount > 0) {
    return 'prefix_drift';
  }
  return 'cache_optimal';
}

export function auditKvPrefixCacheStability(
  turns: PromptTurnSnapshot[],
  options: KvCacheAuditOptions = {}
): KvPrefixCacheAuditReport {
  const targetHitRate = options.targetHitRate ?? DEFAULT_TARGET_HIT_RATE;
  const charsPerToken = Math.max(1, options.charsPerToken ?? DEFAULT_CHARS_PER_TOKEN);
  const findings: PrefixMutationFinding[] = [];

  let volatilePatternCount = 0;
  for (const turn of turns) {
    const prefix = assembleCacheablePrefix(turn);
    volatilePatternCount += scanVolatilePatterns(turn, prefix, findings);
  }

  const { reuseRatios, mutationCount, wastedTokens } = compareConsecutiveTurns(
    turns,
    charsPerToken,
    findings
  );

  const minPrefixReuseRatio =
    reuseRatios.length === 0 ? 1 : Math.round(Math.min(...reuseRatios) * 1000) / 1000;
  const meanPrefixReuseRatio =
    reuseRatios.length === 0
      ? 1
      : Math.round((reuseRatios.reduce((acc, r) => acc + r, 0) / reuseRatios.length) * 1000) / 1000;

  return {
    status: resolveCacheStatus(
      meanPrefixReuseRatio,
      targetHitRate,
      volatilePatternCount,
      mutationCount
    ),
    turnCount: turns.length,
    targetHitRate,
    estimatedCacheHitRate: meanPrefixReuseRatio,
    minPrefixReuseRatio,
    meanPrefixReuseRatio,
    prefixMutationCount: mutationCount,
    volatilePatternCount,
    estimatedWastedTokens: wastedTokens,
    findings,
  };
}
