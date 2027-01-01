/**
 * KV-Cache-First Prefix-Stable Tool Budget Governor (Ontology Phase 2b)
 *
 * Partitions an agent's tool set into:
 *  1. A byte-stable lexicographically sorted core prefix (pinned across turns
 *     with a deterministic SHA-256 fingerprint for >85% Vertex context-cache hits).
 *  2. A priority-sorted, budget-capped dynamic tail bounded by tool count and
 *     estimated JSON-schema token budget.
 *
 * @module tools/registry/prefix-stable-budget
 */

import { createHash } from 'node:crypto';

interface ToolBudgetCandidate {
  readonly id: string;
  readonly domain: string;
  readonly description?: string;
  readonly priority?: number;
  readonly estimatedTokens?: number;
}

interface ToolBudgetPlanInput {
  readonly candidates: readonly ToolBudgetCandidate[];
  readonly coreToolIds: readonly string[];
  readonly maxDynamicTools?: number;
  readonly maxTotalSchemaTokens?: number;
}

interface ToolBudgetPlan {
  readonly coreTools: readonly ToolBudgetCandidate[];
  readonly dynamicTools: readonly ToolBudgetCandidate[];
  readonly droppedToolIds: readonly string[];
  readonly orderedToolIds: readonly string[];
  readonly prefixFingerprint: string;
  readonly coreTokens: number;
  readonly dynamicTokens: number;
  readonly totalTokens: number;
}

interface PrefixStabilityReport {
  readonly cacheCompatible: boolean;
  readonly prefixChurn: boolean;
  readonly previousFingerprint: string | null;
  readonly currentFingerprint: string;
}

const DEFAULT_MAX_DYNAMIC_TOOLS = 16;
const DEFAULT_MAX_TOTAL_SCHEMA_TOKENS = 6_000;
const BASE_TOOL_SCHEMA_TOKENS = 65;

/** Deterministic token estimate for a tool declaration schema (~4 chars/token + envelope). */
function estimateSingleToolTokens(candidate: ToolBudgetCandidate): number {
  if (
    candidate.estimatedTokens !== undefined &&
    Number.isFinite(candidate.estimatedTokens) &&
    candidate.estimatedTokens > 0
  ) {
    return Math.ceil(candidate.estimatedTokens);
  }
  const descLen = candidate.description?.length ?? 0;
  return BASE_TOOL_SCHEMA_TOKENS + Math.ceil((candidate.id.length + descLen) / 4);
}

/** Deterministic SHA-256 fingerprint over the sorted core prefix schema descriptors. */
function computeCorePrefixFingerprint(coreTools: readonly ToolBudgetCandidate[]): string {
  const canonical = coreTools.map((t) => `${t.id}|${t.domain}|${t.description ?? ''}`).join('\n');
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/**
 * Builds a KV-cache-friendly tool declaration plan:
 * - Core tools always appear first in strict lexicographical ID order so the
 *   serialized tool schema prefix stays byte-identical across turns.
 * - Dynamic tools fill the remaining count and token budget in descending
 *   priority order (tie-broken lexicographically by ID).
 */
export function planPrefixStableToolBudget(input: ToolBudgetPlanInput): ToolBudgetPlan {
  const maxDynamic = Math.max(0, Math.floor(input.maxDynamicTools ?? DEFAULT_MAX_DYNAMIC_TOOLS));
  const maxTokens = Math.max(
    1,
    Math.floor(input.maxTotalSchemaTokens ?? DEFAULT_MAX_TOTAL_SCHEMA_TOKENS)
  );

  const coreSet = new Set(input.coreToolIds.map((id) => id.trim()).filter(Boolean));
  const deduped = new Map<string, ToolBudgetCandidate>();
  for (const cand of input.candidates) {
    const id = cand.id.trim();
    if (!id || deduped.has(id)) continue;
    deduped.set(id, { ...cand, id });
  }

  const coreTools: ToolBudgetCandidate[] = [];
  const dynamicPool: ToolBudgetCandidate[] = [];
  for (const cand of deduped.values()) {
    if (coreSet.has(cand.id)) coreTools.push(cand);
    else dynamicPool.push(cand);
  }

  coreTools.sort((a, b) => a.id.localeCompare(b.id));
  dynamicPool.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id));

  let coreTokens = 0;
  for (const t of coreTools) coreTokens += estimateSingleToolTokens(t);

  const dynamicTools: ToolBudgetCandidate[] = [];
  const droppedToolIds: string[] = [];
  let dynamicTokens = 0;

  for (const cand of dynamicPool) {
    const cost = estimateSingleToolTokens(cand);
    const fitsCount = dynamicTools.length < maxDynamic;
    const fitsTokens = coreTokens + dynamicTokens + cost <= maxTokens;
    if (fitsCount && fitsTokens) {
      dynamicTools.push(cand);
      dynamicTokens += cost;
    } else {
      droppedToolIds.push(cand.id);
    }
  }

  const orderedToolIds = [...coreTools.map((t) => t.id), ...dynamicTools.map((t) => t.id)];
  return {
    coreTools,
    dynamicTools,
    droppedToolIds,
    orderedToolIds,
    prefixFingerprint: computeCorePrefixFingerprint(coreTools),
    coreTokens,
    dynamicTokens,
    totalTokens: coreTokens + dynamicTokens,
  };
}

/** Checks whether the core tool prefix remained byte-identical across consecutive turns. */
export function evaluatePrefixStability(
  previousFingerprint: string | null | undefined,
  currentFingerprint: string
): PrefixStabilityReport {
  const prev = previousFingerprint ?? null;
  const cacheCompatible = prev !== null && prev === currentFingerprint;
  return {
    cacheCompatible,
    prefixChurn: prev !== null && prev !== currentFingerprint,
    previousFingerprint: prev,
    currentFingerprint,
  };
}
