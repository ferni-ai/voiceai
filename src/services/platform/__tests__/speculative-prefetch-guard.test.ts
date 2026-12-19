import { describe, expect, it } from 'vitest';
import { SpeculativePrefetchGuard, type PrefetchCandidate } from '../speculative-prefetch-guard.js';
import { simulateSpeculativePrefetchSession } from '../speculative-prefetch-simulator.js';

function makeCandidate(overrides: Partial<PrefetchCandidate> = {}): PrefetchCandidate {
  return {
    turnId: 'turn-1',
    toolName: 'calendar.listEvents',
    riskTier: 'T0',
    idempotent: true,
    sideEffectFree: true,
    canonicalArgsKey: 'day=tomorrow',
    partialTranscript: 'whats on my calendar tomorrow morning',
    stabilityScore: 0.9,
    nowMs: 1_000,
    ...overrides,
  };
}

describe('SpeculativePrefetchGuard', () => {
  it('fails closed on non-T0, non-idempotent, or side-effecting tools', () => {
    const guard = new SpeculativePrefetchGuard();

    expect(guard.beginPrefetch(makeCandidate({ riskTier: 'T1' })).reasonCode).toBe(
      'REJECTED_NON_T0_TIER'
    );
    expect(guard.beginPrefetch(makeCandidate({ idempotent: false })).reasonCode).toBe(
      'REJECTED_NOT_IDEMPOTENT'
    );
    expect(guard.beginPrefetch(makeCandidate({ sideEffectFree: false })).reasonCode).toBe(
      'REJECTED_HAS_SIDE_EFFECTS'
    );
    expect(guard.getMetrics().rejectedNonT0).toBe(3);
  });

  it('reuses a ready T0 prefetch when the final transcript matches within TTL', () => {
    const guard = new SpeculativePrefetchGuard();
    const attempt = guard.beginPrefetch(makeCandidate());
    expect(attempt.allowed).toBe(true);
    expect(attempt.prefetchKey).toBeTruthy();
    expect(guard.markReady(attempt.prefetchKey ?? '', { events: ['Standup'] })).toBe(true);

    const consumed = guard.consumeForFinalTurn({
      turnId: 'turn-1',
      toolName: 'calendar.listEvents',
      canonicalArgsKey: 'day=tomorrow',
      finalTranscript: 'whats on my calendar tomorrow morning please',
      nowMs: 2_200,
    });
    expect(consumed).toEqual({ hit: true, payload: { events: ['Standup'] } });
    expect(guard.getMetrics().cacheHits).toBe(1);
  });

  it('aborts in-flight prefetch and discards state immediately on caller barge-in', () => {
    const guard = new SpeculativePrefetchGuard();
    const attempt = guard.beginPrefetch(makeCandidate());
    expect(attempt.signal?.aborted).toBe(false);

    const abortedCount = guard.onBargeIn('turn-1');
    expect(abortedCount).toBe(1);
    expect(attempt.signal?.aborted).toBe(true);
    expect(guard.markReady(attempt.prefetchKey ?? '', { stale: true })).toBe(false);

    const consumed = guard.consumeForFinalTurn({
      turnId: 'turn-1',
      toolName: 'calendar.listEvents',
      canonicalArgsKey: 'day=tomorrow',
      finalTranscript: 'whats on my calendar tomorrow morning',
      nowMs: 1_500,
    });
    expect(consumed.hit).toBe(false);
    expect(guard.getMetrics().abortedBargeIn).toBe(1);
  });

  it('aborts prefetch on hypothesis drift and discards expired payloads', () => {
    const guard = new SpeculativePrefetchGuard();
    const first = guard.beginPrefetch(makeCandidate());
    expect(guard.onHypothesisUpdate('turn-1', 'actually play jazz music in kitchen')).toBe(1);
    expect(first.signal?.aborted).toBe(true);

    const second = guard.beginPrefetch(
      makeCandidate({ turnId: 'turn-2', nowMs: 1_000, canonicalArgsKey: 'day=friday' })
    );
    guard.markReady(second.prefetchKey ?? '', { events: [] });
    const expired = guard.consumeForFinalTurn({
      turnId: 'turn-2',
      toolName: 'calendar.listEvents',
      canonicalArgsKey: 'day=friday',
      finalTranscript: 'whats on my calendar tomorrow morning',
      nowMs: 9_000,
    });
    expect(expired.hit).toBe(false);
    expect(guard.getMetrics().abortedDrift).toBe(1);
    expect(guard.getMetrics().expiredDiscards).toBe(1);
  });

  it('runs deterministic session simulation for route evaluation', () => {
    const summary = simulateSpeculativePrefetchSession([
      { type: 'partial', candidate: makeCandidate(), payload: { count: 2 } },
      {
        type: 'final_turn',
        turnId: 'turn-1',
        toolName: 'calendar.listEvents',
        canonicalArgsKey: 'day=tomorrow',
        finalTranscript: 'whats on my calendar tomorrow morning',
        nowMs: 1_800,
      },
    ]);
    expect(summary.eventResults).toEqual([
      { type: 'partial', allowed: true, reasonCode: 'PREFETCH_STARTED' },
      { type: 'final_turn', cacheHit: true },
    ]);
    expect(summary.metrics.cacheHits).toBe(1);
  });
});
