/**
 * Deterministic Unit Tests for Speculative Read-Only Tool Prefetcher
 *
 * Proves:
 * - Only allowlisted read-only tools prefetch; mutating/outbound tools fail closed
 * - High-confidence (>= 0.85) matches deduplicate in-flight work and enforce 15s TTL
 * - Interim transcript divergence aborts in-flight prefetch cleanly via AbortSignal
 * - Populating tool-response-cache delivers a 0ms cache hit in tool-dispatcher
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkToolCache,
  clearSessionToolCache,
  resetToolResponseCache,
  setToolCache,
} from '../../../services/performance/tool-response-cache.js';
import { executeTool } from '../../../agents/shared/tool-dispatcher.js';
import {
  createSpeculativePrefetcher,
  isSpeculativeEffectSafe,
  isSpeculativePrefetchEligible,
  SPECULATIVE_PREFETCH_MIN_CONFIDENCE,
  SPECULATIVE_PREFETCH_TTL_MS,
} from '../speculative-prefetch.js';

describe('speculative-prefetch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    resetToolResponseCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetToolResponseCache();
  });

  it('allows only strictly read-only lookup tools and rejects mutating/outbound tools fail-closed', async () => {
    const allowed = [
      'getWeatherForecast',
      'getCalendarToday',
      'getReminders',
      'getCurrentContext',
      'getNews',
    ];
    for (const tool of allowed) {
      expect(isSpeculativePrefetchEligible(tool)).toBe(true);
    }

    const rejected = [
      'createCalendarEvent',
      'scheduleEvent',
      'sendText',
      'sendEmail',
      'makeCall',
      'saveMemory',
      'playMusic',
      'deleteTask',
      'unknownLookup',
      '',
    ];
    const cacheSet = vi.fn();
    const executor = vi.fn().mockResolvedValue({ ok: true });
    const prefetcher = createSpeculativePrefetcher({ cache: { set: cacheSet } });

    for (const toolName of rejected) {
      expect(isSpeculativePrefetchEligible(toolName)).toBe(false);
      const outcome = await prefetcher.prefetch({
        sessionId: 'sess-reject',
        toolName,
        args: {},
        confidence: 0.99,
        executor,
      });
      expect(outcome).toEqual({ status: 'rejected', reason: 'not_eligible' });
    }
    expect(executor).not.toHaveBeenCalled();
    expect(cacheSet).not.toHaveBeenCalled();
  });

  it('skips below 0.85 confidence and caches at >= 0.85 with a strict 15s TTL', async () => {
    const cacheSet = vi.fn();
    const executor = vi.fn().mockResolvedValue({ tempF: 72 });
    const prefetcher = createSpeculativePrefetcher({ cache: { set: cacheSet } });

    const low = await prefetcher.prefetch({
      sessionId: 'sess-conf',
      toolName: 'getWeatherForecast',
      args: { city: 'Austin' },
      confidence: SPECULATIVE_PREFETCH_MIN_CONFIDENCE - 0.01,
      executor,
    });
    expect(low).toEqual({ status: 'skipped', reason: 'low_confidence' });
    expect(executor).not.toHaveBeenCalled();

    const high = await prefetcher.prefetch({
      sessionId: 'sess-conf',
      toolName: 'getWeatherForecast',
      args: { city: 'Austin' },
      confidence: SPECULATIVE_PREFETCH_MIN_CONFIDENCE,
      executor,
    });
    expect(high).toEqual({ status: 'cached' });
    expect(executor).toHaveBeenCalledTimes(1);
    expect(cacheSet).toHaveBeenCalledWith(
      'sess-conf',
      'getWeatherForecast',
      { city: 'Austin' },
      { tempF: 72 },
      SPECULATIVE_PREFETCH_TTL_MS
    );
  });

  it('deduplicates concurrent in-flight prefetches across equivalent normalized args', async () => {
    let resolveFetch!: (value: unknown) => void;
    const executor = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    const cacheSet = vi.fn();
    const prefetcher = createSpeculativePrefetcher({ cache: { set: cacheSet } });

    const first = prefetcher.prefetch({
      sessionId: 'sess-dedup',
      toolName: 'getWeatherForecast',
      args: { city: 'Seattle', days: 3 },
      confidence: 0.92,
      interimTranscript: 'whats the weather forecast for seattle',
      executor,
    });
    const second = prefetcher.prefetch({
      sessionId: 'sess-dedup',
      toolName: 'getweatherforecast',
      args: { days: 3, city: 'Seattle' },
      confidence: 0.95,
      interimTranscript: 'whats the weather forecast for seattle three days',
      executor,
    });

    expect(prefetcher.getInFlightCount('sess-dedup')).toBe(1);
    expect(executor).toHaveBeenCalledTimes(1);

    resolveFetch({ forecast: 'rainy' });
    const [r1, r2] = await Promise.all([first, second]);
    expect(r1).toEqual({ status: 'cached' });
    expect(r2).toEqual({ status: 'deduped' });
    expect(cacheSet).toHaveBeenCalledTimes(1);
    expect(prefetcher.getInFlightCount('sess-dedup')).toBe(0);
  });

  it('aborts in-flight prefetch cleanly when interim transcript diverges before end-of-turn', async () => {
    let observedSignal: AbortSignal | undefined;
    let resolveFetch!: (value: unknown) => void;
    const executor = vi.fn((signal: AbortSignal) => {
      observedSignal = signal;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    });
    const cacheSet = vi.fn();
    const prefetcher = createSpeculativePrefetcher({ cache: { set: cacheSet } });

    const pending = prefetcher.prefetch({
      sessionId: 'sess-diverge',
      toolName: 'getCalendarToday',
      args: {},
      confidence: 0.9,
      interimTranscript: 'what is on my calendar today',
      executor,
    });

    // Non-divergent continuation keeps prefetch alive
    const keptCancelled = prefetcher.onInterimTranscript(
      'sess-diverge',
      'what is on my calendar today please'
    );
    expect(keptCancelled).toBe(0);
    expect(observedSignal?.aborted).toBe(false);

    // Caller pivots to an unrelated topic -> aborts cleanly
    const abortedCount = prefetcher.onInterimTranscript(
      'sess-diverge',
      'actually tell me a joke about penguins'
    );
    expect(abortedCount).toBe(1);
    expect(observedSignal?.aborted).toBe(true);

    resolveFetch({ events: ['standup'] });
    const outcome = await pending;
    expect(outcome.status).toBe('aborted');
    expect(cacheSet).not.toHaveBeenCalled();
  });

  it('populates tool-response-cache (15s TTL) for a 0ms cache hit in tool-dispatcher', async () => {
    const sessionId = 'sess-dispatcher-hit';
    const prefetcher = createSpeculativePrefetcher({
      cache: {
        has: (sid, tool, args) => checkToolCache(sid, tool, args).hit,
        set: (sid, tool, args, result, ttlMs) => setToolCache(sid, tool, args, result, ttlMs),
      },
    });

    const prefetchedPayload = 'Austin forecast: 76F and sunny.';
    const outcome = await prefetcher.prefetch({
      sessionId,
      toolName: 'getWeatherForecast',
      args: { city: 'Austin' },
      confidence: 0.93,
      interimTranscript: 'check the weather forecast for austin',
      executor: async () => prefetchedPayload,
    });
    expect(outcome).toEqual({ status: 'cached' });

    // Immediate tool-dispatcher invocation serves 0ms cache hit
    const dispatched = await executeTool(
      { name: 'getWeatherForecast', args: { city: 'Austin' } },
      { sessionId, personaId: 'ferni' }
    );
    expect(dispatched.success).toBe(true);
    expect(dispatched.fromCache).toBe(true);
    expect(dispatched.durationMs).toBe(0);
    expect(dispatched.result).toBe(prefetchedPayload);

    // Tight 15s TTL expires cleanly
    vi.advanceTimersByTime(SPECULATIVE_PREFETCH_TTL_MS + 1);
    expect(checkToolCache(sessionId, 'getWeatherForecast', { city: 'Austin' }).hit).toBe(false);
    clearSessionToolCache(sessionId);
  });

  it('cleans up inFlight entry if executor throws synchronously and resolves promptly on abort', async () => {
    const cacheSet = vi.fn();
    const prefetcher = createSpeculativePrefetcher({ cache: { set: cacheSet } });

    const syncBoom = vi.fn(() => {
      throw new Error('sync explosion');
    });
    const failed = await prefetcher.prefetch({
      sessionId: 'sess-sync',
      toolName: 'getNews',
      args: { topic: 'tech' },
      confidence: 0.91,
      executor: syncBoom,
    });
    expect(failed).toEqual({ status: 'failed' });
    expect(prefetcher.getInFlightCount('sess-sync')).toBe(0);

    // Subsequent prefetch with the exact same key succeeds (no leaked dead entry)
    const recovered = await prefetcher.prefetch({
      sessionId: 'sess-sync',
      toolName: 'getNews',
      args: { topic: 'tech' },
      confidence: 0.91,
      executor: async () => ['Headline A'],
    });
    expect(recovered).toEqual({ status: 'cached' });

    // Hung executor ignoring signal resolves immediately when external signal aborts
    const controller = new AbortController();
    const hung = prefetcher.prefetch({
      sessionId: 'sess-hung',
      toolName: 'getReminders',
      args: {},
      confidence: 0.95,
      signal: controller.signal,
      executor: () =>
        new Promise(() => {
          /* intentionally ignores signal */
        }),
    });
    expect(prefetcher.getInFlightCount('sess-hung')).toBe(1);
    controller.abort();
    const aborted = await hung;
    expect(aborted.status).toBe('aborted');
    expect(prefetcher.getInFlightCount('sess-hung')).toBe(0);
  });

  it('enforces fail-closed effect-safety proofs and tracks prefetch stats', async () => {
    expect(isSpeculativeEffectSafe('getWeatherForecast')).toBe(true);
    expect(isSpeculativeEffectSafe('sendEmail')).toBe(false);
    expect(isSpeculativeEffectSafe('payBill')).toBe(false);
    expect(isSpeculativeEffectSafe('createCalendarEvent')).toBe(false);
    expect(
      isSpeculativeEffectSafe('getWeatherForecast', {
        id: 'payBill',
        domain: 'finance',
      })
    ).toBe(false);

    const cacheSet = vi.fn();
    const executor = vi.fn().mockResolvedValue({ ok: true });
    const prefetcher = createSpeculativePrefetcher({
      cache: { set: cacheSet },
      verifySpeculativelySafe: (name) => name !== 'getCalendarToday',
    });

    const blockedByProof = await prefetcher.prefetch({
      sessionId: 'sess-proof',
      toolName: 'getCalendarToday',
      args: {},
      confidence: 0.96,
      executor,
    });
    expect(blockedByProof).toEqual({ status: 'rejected', reason: 'failed_safety_proof' });

    const blockedNotEligible = await prefetcher.prefetch({
      sessionId: 'sess-proof',
      toolName: 'sendText',
      args: {},
      confidence: 0.99,
      executor,
    });
    expect(blockedNotEligible).toEqual({ status: 'rejected', reason: 'not_eligible' });

    const allowed = await prefetcher.prefetch({
      sessionId: 'sess-proof',
      toolName: 'getWeatherForecast',
      args: { city: 'NYC' },
      confidence: 0.95,
      executor,
    });
    expect(allowed).toEqual({ status: 'cached' });

    expect(prefetcher.getStats()).toEqual({
      attempted: 3,
      cached: 1,
      deduped: 0,
      rejectedNotEligible: 1,
      rejectedBySafetyProof: 1,
      aborted: 0,
      failed: 0,
    });
    expect(executor).toHaveBeenCalledTimes(1);
  });
});
