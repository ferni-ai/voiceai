/**
 * Speculative T0 Read-Prefetch Guard & Barge-In Cancellation Controller.
 *
 * Enables latency-hiding speculative execution strictly for idempotent,
 * side-effect-free T0 read tools during stable partial ASR hypotheses, with
 * deterministic AbortController cancellation on barge-in, hypothesis drift,
 * or TTL expiry so stale speculative state can never leak into a turn.
 *
 * Pure L2/L3 controller: zero vendor SDKs, zero network I/O, zero PII logs.
 *
 * @module services/platform/speculative-prefetch-guard
 */

type ToolRiskTier = 'T0' | 'T1' | 'T2' | 'T3';

export interface PrefetchCandidate {
  readonly turnId: string;
  readonly toolName: string;
  readonly riskTier: ToolRiskTier;
  readonly idempotent: boolean;
  readonly sideEffectFree: boolean;
  readonly canonicalArgsKey: string;
  readonly partialTranscript: string;
  readonly stabilityScore: number;
  readonly nowMs: number;
}

export interface PrefetchPolicy {
  readonly minStabilityScore: number;
  readonly minPrefixTokens: number;
  readonly minHypothesisOverlap: number;
  readonly cacheTtlMs: number;
  readonly maxConcurrentPerTurn: number;
}

interface PrefetchAttemptDecision {
  readonly allowed: boolean;
  readonly prefetchKey: string | null;
  readonly reasonCode:
    | 'PREFETCH_STARTED'
    | 'PREFETCH_DEDUPED_IN_FLIGHT'
    | 'REJECTED_NON_T0_TIER'
    | 'REJECTED_NOT_IDEMPOTENT'
    | 'REJECTED_HAS_SIDE_EFFECTS'
    | 'REJECTED_UNSTABLE_HYPOTHESIS'
    | 'REJECTED_PREFIX_TOO_SHORT'
    | 'REJECTED_CONCURRENCY_CAP';
  readonly signal?: AbortSignal;
}

export interface PrefetchMetrics {
  readonly started: number;
  readonly deduped: number;
  readonly cacheHits: number;
  readonly abortedBargeIn: number;
  readonly abortedDrift: number;
  readonly expiredDiscards: number;
  readonly rejectedNonT0: number;
  readonly rejectedUnstable: number;
}

export const DEFAULT_SPECULATIVE_PREFETCH_POLICY: PrefetchPolicy = {
  minStabilityScore: 0.75,
  minPrefixTokens: 3,
  minHypothesisOverlap: 0.6,
  cacheTtlMs: 4_000,
  maxConcurrentPerTurn: 2,
};

interface ActivePrefetchEntry {
  readonly key: string;
  readonly turnId: string;
  readonly toolName: string;
  readonly canonicalArgsKey: string;
  readonly hypothesisTokens: ReadonlySet<string>;
  readonly startedAtMs: number;
  readonly controller: AbortController;
  status: 'in_flight' | 'ready' | 'aborted_barge_in' | 'aborted_drift' | 'expired';
  payload?: unknown;
}

function tokenize(text: string): ReadonlySet<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 0);
  return new Set(words);
}

function jaccardOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function makePrefetchKey(turnId: string, toolName: string, canonicalArgsKey: string): string {
  return `${turnId}::${toolName}::${canonicalArgsKey}`;
}

export class SpeculativePrefetchGuard {
  private readonly policy: PrefetchPolicy;
  private readonly entries = new Map<string, ActivePrefetchEntry>();
  private counters = {
    started: 0,
    deduped: 0,
    cacheHits: 0,
    abortedBargeIn: 0,
    abortedDrift: 0,
    expiredDiscards: 0,
    rejectedNonT0: 0,
    rejectedUnstable: 0,
  };

  constructor(policy: PrefetchPolicy = DEFAULT_SPECULATIVE_PREFETCH_POLICY) {
    this.policy = policy;
  }

  public beginPrefetch(candidate: PrefetchCandidate): PrefetchAttemptDecision {
    const safetyRejection = this.checkSafetyEligibility(candidate);
    if (safetyRejection) return safetyRejection;

    const tokens = tokenize(candidate.partialTranscript);
    if (candidate.stabilityScore < this.policy.minStabilityScore) {
      this.counters.rejectedUnstable += 1;
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_UNSTABLE_HYPOTHESIS' };
    }
    if (tokens.size < this.policy.minPrefixTokens) {
      this.counters.rejectedUnstable += 1;
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_PREFIX_TOO_SHORT' };
    }

    const key = makePrefetchKey(candidate.turnId, candidate.toolName, candidate.canonicalArgsKey);
    const existing = this.entries.get(key);
    if (existing && (existing.status === 'in_flight' || existing.status === 'ready')) {
      this.counters.deduped += 1;
      return {
        allowed: false,
        prefetchKey: key,
        reasonCode: 'PREFETCH_DEDUPED_IN_FLIGHT',
        signal: existing.controller.signal,
      };
    }

    if (this.countActiveForTurn(candidate.turnId) >= this.policy.maxConcurrentPerTurn) {
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_CONCURRENCY_CAP' };
    }

    const controller = new AbortController();
    this.entries.set(key, {
      key,
      turnId: candidate.turnId,
      toolName: candidate.toolName,
      canonicalArgsKey: candidate.canonicalArgsKey,
      hypothesisTokens: tokens,
      startedAtMs: candidate.nowMs,
      controller,
      status: 'in_flight',
    });
    this.counters.started += 1;
    return {
      allowed: true,
      prefetchKey: key,
      reasonCode: 'PREFETCH_STARTED',
      signal: controller.signal,
    };
  }

  public markReady(prefetchKey: string, payload: unknown): boolean {
    const entry = this.entries.get(prefetchKey);
    if (!entry || entry.status !== 'in_flight' || entry.controller.signal.aborted) {
      return false;
    }
    entry.status = 'ready';
    entry.payload = payload;
    return true;
  }

  public onHypothesisUpdate(turnId: string, updatedTranscript: string): number {
    const updatedTokens = tokenize(updatedTranscript);
    let aborted = 0;
    for (const entry of this.entries.values()) {
      if (entry.turnId !== turnId) continue;
      if (entry.status !== 'in_flight' && entry.status !== 'ready') continue;
      const overlap = jaccardOverlap(entry.hypothesisTokens, updatedTokens);
      if (overlap < this.policy.minHypothesisOverlap) {
        entry.status = 'aborted_drift';
        entry.payload = undefined;
        entry.controller.abort('hypothesis_drift');
        this.counters.abortedDrift += 1;
        aborted += 1;
      }
    }
    return aborted;
  }

  public onBargeIn(turnId: string): number {
    let aborted = 0;
    for (const entry of this.entries.values()) {
      if (entry.turnId !== turnId) continue;
      if (entry.status !== 'in_flight' && entry.status !== 'ready') continue;
      entry.status = 'aborted_barge_in';
      entry.payload = undefined;
      entry.controller.abort('caller_barge_in');
      this.counters.abortedBargeIn += 1;
      aborted += 1;
    }
    return aborted;
  }

  public consumeForFinalTurn(input: {
    readonly turnId: string;
    readonly toolName: string;
    readonly canonicalArgsKey: string;
    readonly finalTranscript: string;
    readonly nowMs: number;
  }): { readonly hit: boolean; readonly payload?: unknown } {
    const key = makePrefetchKey(input.turnId, input.toolName, input.canonicalArgsKey);
    const entry = this.entries.get(key);
    if (!entry || entry.status !== 'ready') return { hit: false };

    if (input.nowMs - entry.startedAtMs > this.policy.cacheTtlMs) {
      entry.status = 'expired';
      entry.payload = undefined;
      this.counters.expiredDiscards += 1;
      return { hit: false };
    }

    const overlap = jaccardOverlap(entry.hypothesisTokens, tokenize(input.finalTranscript));
    if (overlap < this.policy.minHypothesisOverlap) {
      entry.status = 'aborted_drift';
      entry.payload = undefined;
      this.counters.abortedDrift += 1;
      return { hit: false };
    }

    const { payload } = entry;
    this.entries.delete(key);
    this.counters.cacheHits += 1;
    return { hit: true, payload };
  }

  public getMetrics(): PrefetchMetrics {
    return { ...this.counters };
  }

  private checkSafetyEligibility(candidate: PrefetchCandidate): PrefetchAttemptDecision | null {
    if (candidate.riskTier !== 'T0') {
      this.counters.rejectedNonT0 += 1;
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_NON_T0_TIER' };
    }
    if (!candidate.idempotent) {
      this.counters.rejectedNonT0 += 1;
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_NOT_IDEMPOTENT' };
    }
    if (!candidate.sideEffectFree) {
      this.counters.rejectedNonT0 += 1;
      return { allowed: false, prefetchKey: null, reasonCode: 'REJECTED_HAS_SIDE_EFFECTS' };
    }
    return null;
  }

  private countActiveForTurn(turnId: string): number {
    let active = 0;
    for (const entry of this.entries.values()) {
      if (entry.turnId === turnId && (entry.status === 'in_flight' || entry.status === 'ready')) {
        active += 1;
      }
    }
    return active;
  }
}
