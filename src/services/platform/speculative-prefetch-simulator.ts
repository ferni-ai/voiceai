/**
 * Deterministic session simulator for the Speculative T0 Prefetch Guard.
 *
 * Replays ordered partial ASR, hypothesis-drift, barge-in, and final-turn
 * events through `SpeculativePrefetchGuard` for route evaluation and tests.
 *
 * @module services/platform/speculative-prefetch-simulator
 */

import {
  DEFAULT_SPECULATIVE_PREFETCH_POLICY,
  SpeculativePrefetchGuard,
  type PrefetchCandidate,
  type PrefetchMetrics,
  type PrefetchPolicy,
} from './speculative-prefetch-guard.js';

export type PrefetchSimulationEvent =
  | { readonly type: 'partial'; readonly candidate: PrefetchCandidate; readonly payload?: unknown }
  | { readonly type: 'hypothesis_update'; readonly turnId: string; readonly transcript: string }
  | { readonly type: 'barge_in'; readonly turnId: string }
  | {
      readonly type: 'final_turn';
      readonly turnId: string;
      readonly toolName: string;
      readonly canonicalArgsKey: string;
      readonly finalTranscript: string;
      readonly nowMs: number;
    };

interface PrefetchSimulationSummary {
  readonly eventResults: ReadonlyArray<{
    readonly type: PrefetchSimulationEvent['type'];
    readonly allowed?: boolean;
    readonly reasonCode?: string;
    readonly abortedCount?: number;
    readonly cacheHit?: boolean;
  }>;
  readonly metrics: PrefetchMetrics;
}

export function simulateSpeculativePrefetchSession(
  events: readonly PrefetchSimulationEvent[],
  guardOrPolicy: SpeculativePrefetchGuard | PrefetchPolicy = DEFAULT_SPECULATIVE_PREFETCH_POLICY
): PrefetchSimulationSummary {
  const guard =
    guardOrPolicy instanceof SpeculativePrefetchGuard
      ? guardOrPolicy
      : new SpeculativePrefetchGuard(guardOrPolicy);
  const eventResults: Array<{
    readonly type: PrefetchSimulationEvent['type'];
    readonly allowed?: boolean;
    readonly reasonCode?: string;
    readonly abortedCount?: number;
    readonly cacheHit?: boolean;
  }> = [];

  for (const event of events) {
    if (event.type === 'partial') {
      const decision = guard.beginPrefetch(event.candidate);
      if (decision.allowed && decision.prefetchKey && event.payload !== undefined) {
        guard.markReady(decision.prefetchKey, event.payload);
      }
      eventResults.push({
        type: 'partial',
        allowed: decision.allowed,
        reasonCode: decision.reasonCode,
      });
    } else if (event.type === 'hypothesis_update') {
      const abortedCount = guard.onHypothesisUpdate(event.turnId, event.transcript);
      eventResults.push({ type: 'hypothesis_update', abortedCount });
    } else if (event.type === 'barge_in') {
      const abortedCount = guard.onBargeIn(event.turnId);
      eventResults.push({ type: 'barge_in', abortedCount });
    } else {
      const consumed = guard.consumeForFinalTurn(event);
      eventResults.push({ type: 'final_turn', cacheHit: consumed.hit });
    }
  }

  return { eventResults, metrics: guard.getMetrics() };
}
