/**
 * Deterministic Unit Tests for Unified Voice Tool Runtime & Tool Dispatcher Integration
 *
 * Proves:
 * - Barge-in AbortSignal cancels slow read-only tools cleanly without poisoning circuits
 * - Bounded session-scoped write idempotency prevents duplicate mutating executions
 * - Emotion-aware spoken presence (semantic-tool-presence.ts) emits initial (800ms),
 *   still_here (3500ms), and complete cues + attaches generateToolTimingContext metadata
 * - Expanded domain circuit breakers (weather, calendar, search, news, travel) trip &
 *   fall back to stale cache or graceful copy cleanly
 * - Bounded output sanitization caps oversized / circular / malformed tool payloads
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { circuitBreaker } from '../circuit-breaker.js';
import { toolCache } from '../tool-cache.js';
import { isMutatingTool, sanitizeToolOutput } from '../tool-output-guard.js';
import { createVoiceToolRuntime, type PresenceCue } from '../voice-tool-runtime.js';
import { executeTool } from '../../../agents/shared/tool-dispatcher.js';
import { resetToolResponseCache } from '../../../services/performance/tool-response-cache.js';

describe('voice-tool-runtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    circuitBreaker.resetAll();
    toolCache.clear();
    resetToolResponseCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    circuitBreaker.resetAll();
    toolCache.clear();
    resetToolResponseCache();
  });

  describe('barge-in AbortSignal & write idempotency', () => {
    it('cancels a slow read-only tool cleanly on barge-in without emitting late cues or tripping circuit', async () => {
      const runtime = createVoiceToolRuntime();
      const controller = new AbortController();
      const cues: PresenceCue[] = [];
      const neverResolves = vi.fn(
        () =>
          new Promise<string>(() => {
            /* intentionally pending until barge-in */
          })
      );

      const promise = runtime.execute({
        sessionId: 'sess-barge',
        toolName: 'getWeatherForecast',
        args: { city: 'Denver' },
        domain: 'weather',
        signal: controller.signal,
        callerEmotion: 'anxious',
        onPresenceCue: (cue) => cues.push(cue),
        executor: neverResolves,
      });

      await vi.advanceTimersByTimeAsync(250);
      controller.abort();
      const outcome = await promise;

      expect(outcome.success).toBe(false);
      expect(outcome.aborted).toBe(true);
      expect(circuitBreaker.getState('weather').failures).toBe(0);
      expect(circuitBreaker.getState('weather').state).toBe('closed');

      // Ensure timers were cleared: advancing past 5s emits zero late cues
      await vi.advanceTimersByTimeAsync(5000);
      expect(cues).toHaveLength(0);
    });

    it('prevents duplicate execution of mutating tools via session-scoped idempotency', async () => {
      const runtime = createVoiceToolRuntime();
      const createEvent = vi.fn().mockResolvedValue({ eventId: 'evt-42', created: true });

      const first = await runtime.execute({
        sessionId: 'sess-idem',
        toolName: 'createCalendarEvent',
        args: { title: 'Dentist', at: '2026-12-16T10:00:00Z' },
        domain: 'calendar',
        executor: createEvent,
      });
      const second = await runtime.execute({
        sessionId: 'sess-idem',
        toolName: 'createCalendarEvent',
        args: { at: '2026-12-16T10:00:00Z', title: 'Dentist' },
        domain: 'calendar',
        executor: createEvent,
      });

      expect(first.success).toBe(true);
      expect(first.deduplicated).toBeUndefined();
      expect(second.success).toBe(true);
      expect(second.deduplicated).toBe(true);
      expect(second.result).toEqual({ eventId: 'evt-42', created: true });
      expect(createEvent).toHaveBeenCalledTimes(1);
    });

    it('deduplicates concurrent in-flight mutating calls sharing an explicit idempotencyKey', async () => {
      const runtime = createVoiceToolRuntime();
      let resolveWrite!: (v: unknown) => void;
      const writeFn = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveWrite = resolve;
          })
      );

      const p1 = runtime.execute({
        sessionId: 'sess-concurrent',
        toolName: 'setReminder',
        args: { text: 'Call Mom' },
        idempotencyKey: 'rem-call-mom-1',
        executor: writeFn,
      });
      const p2 = runtime.execute({
        sessionId: 'sess-concurrent',
        toolName: 'setReminder',
        args: { text: 'Call Mom' },
        idempotencyKey: 'rem-call-mom-1',
        executor: writeFn,
      });

      expect(writeFn).toHaveBeenCalledTimes(1);
      resolveWrite({ reminderId: 'r-1' });
      const [o1, o2] = await Promise.all([p1, p2]);
      expect(o1.success).toBe(true);
      expect(o2.success).toBe(true);
      expect(o2.deduplicated).toBe(true);
    });

    it('does not abandon an already-started mutating write on barge-in', async () => {
      const runtime = createVoiceToolRuntime();
      const controller = new AbortController();
      let resolveWrite!: (v: unknown) => void;

      const promise = runtime.execute({
        sessionId: 'sess-write-finish',
        toolName: 'saveReminder',
        args: { title: 'Pay rent' },
        signal: controller.signal,
        executor: () =>
          new Promise((resolve) => {
            resolveWrite = resolve;
          }),
      });

      controller.abort();
      resolveWrite({ saved: true });
      const outcome = await promise;
      expect(outcome.success).toBe(true);
      expect(outcome.aborted).toBeUndefined();
      expect(outcome.result).toEqual({ saved: true });
    });

    it('classifies unknown tool names fail-closed as mutating', () => {
      expect(isMutatingTool('getWeatherForecast')).toBe(false);
      expect(isMutatingTool('searchWeb')).toBe(false);
      expect(isMutatingTool('createCalendarEvent')).toBe(true);
      expect(isMutatingTool('mysteryAction')).toBe(true);
    });
  });

  describe('emotion-aware spoken presence & timing context', () => {
    it('emits initial (800ms), still_here (3500ms), and complete cues and attaches timingContext', async () => {
      const runtime = createVoiceToolRuntime();
      const cues: PresenceCue[] = [];
      let resolveSlow!: (v: unknown) => void;

      const promise = runtime.execute({
        sessionId: 'sess-presence',
        toolName: 'webSearch',
        args: { query: 'best ramen' },
        domain: 'search',
        callerEmotion: 'anxious',
        onPresenceCue: (cue) => cues.push(cue),
        executor: () =>
          new Promise((resolve) => {
            resolveSlow = resolve;
          }),
      });

      // Before 800ms: silence
      await vi.advanceTimersByTimeAsync(750);
      expect(cues).toHaveLength(0);

      // At 800ms: initial process-only cue
      await vi.advanceTimersByTimeAsync(60);
      expect(cues).toHaveLength(1);
      expect(cues[0].stage).toBe('initial');
      expect(cues[0].text.length).toBeGreaterThan(0);
      expect(cues[0].text).not.toBe('...');
      expect(cues[0].text).not.toMatch(/^(?:yes|done|got it|here)\b/i);

      // At 3500ms: still_here cue
      await vi.advanceTimersByTimeAsync(2700);
      expect(cues).toHaveLength(2);
      expect(cues[1].stage).toBe('still_here');
      expect(cues[1].text.length).toBeGreaterThan(0);
      expect(cues[1].text).not.toBe('...');

      // Resolve at ~4000ms
      await vi.advanceTimersByTimeAsync(500);
      resolveSlow({ results: ['Ramen Tatsu-Ya'] });
      const outcome = await promise;

      expect(outcome.success).toBe(true);
      expect(cues).toHaveLength(3);
      expect(cues[2].stage).toBe('complete');
      expect(outcome.timingContext).toBeDefined();
      expect(outcome.timingContext?.wasLong).toBe(true);
      expect(outcome.timingContext?.framingHint.length).toBeGreaterThan(0);
    });

    it('emits zero presence cues for fast completions (< 800ms)', async () => {
      const runtime = createVoiceToolRuntime();
      const cues: PresenceCue[] = [];

      const outcome = await runtime.execute({
        sessionId: 'sess-fast',
        toolName: 'getNews',
        args: {},
        domain: 'news',
        onPresenceCue: (cue) => cues.push(cue),
        executor: async () => ['Headline 1'],
      });

      expect(outcome.success).toBe(true);
      expect(cues).toHaveLength(0);
      expect(outcome.timingContext).toBeUndefined();
    });
  });

  describe('expanded domain circuit breakers (weather, calendar, search, news, travel)', () => {
    const domains: Array<{ domain: string; toolA: string; toolB: string; expectedCopy: RegExp }> = [
      {
        domain: 'weather',
        toolA: 'getWeather',
        toolB: 'getWeatherForecast',
        expectedCopy: /weather/i,
      },
      {
        domain: 'calendar',
        toolA: 'getCalendarToday',
        toolB: 'getSchedule',
        expectedCopy: /calendar/i,
      },
      { domain: 'search', toolA: 'webSearch', toolB: 'deepSearch', expectedCopy: /searching/i },
      { domain: 'news', toolA: 'getNews', toolB: 'searchNews', expectedCopy: /news/i },
      { domain: 'travel', toolA: 'getFlights', toolB: 'getDirections', expectedCopy: /travel/i },
    ];

    for (const { domain, toolA, toolB, expectedCopy } of domains) {
      it(`trips ${domain} circuit breaker and falls back cleanly (stale cache + tool-dispatcher fallback)`, async () => {
        const runtime = createVoiceToolRuntime();
        // Prime stale cache for toolA
        await runtime.execute({
          sessionId: `sess-${domain}`,
          toolName: toolA,
          args: { q: 'test' },
          domain,
          executor: async () => ({ cachedFrom: domain }),
        });

        // Force 3 failures on domain to open circuit
        const failing = vi.fn().mockRejectedValue(new Error(`${domain} upstream 503`));
        for (let i = 0; i < 3; i++) {
          await runtime.execute({
            sessionId: `sess-${domain}`,
            toolName: toolB,
            args: { q: `fail-${i}` },
            domain,
            fallbackValue: `fallback-${domain}`,
            executor: failing,
          });
        }
        expect(circuitBreaker.getState(domain).state).toBe('open');

        // Stale-cache hit on open circuit skips upstream executor
        const skippedExecutor = vi.fn();
        const staleHit = await runtime.execute({
          sessionId: `sess-${domain}`,
          toolName: toolA,
          args: { q: 'test' },
          domain,
          executor: skippedExecutor,
        });
        expect(skippedExecutor).not.toHaveBeenCalled();
        expect(staleHit.success).toBe(true);
        expect(staleHit.circuitOpen).toBe(true);
        expect(staleHit.fromFallback).toBe(true);
        expect(staleHit.result).toEqual({ cachedFrom: domain });

        // Live tool-dispatcher call for uncached toolB returns graceful domain fallback copy
        const dispatched = await executeTool(
          { name: toolB, args: { q: 'uncached' } },
          { sessionId: `sess-disp-${domain}`, personaId: 'ferni' }
        );
        expect(dispatched.circuitOpen).toBe(true);
        expect(String(dispatched.result)).toMatch(expectedCopy);
      });
    }
  });

  describe('bounded tool output sanitization', () => {
    it('strips control chars, breaks cycles, handles throwing getters, and bounds oversized payloads', () => {
      expect(sanitizeToolOutput('hello\x00\x07world')).toBe('helloworld');

      const hugeString = 'a'.repeat(500);
      const boundedString = sanitizeToolOutput(hugeString, 100) as string;
      expect(boundedString.length).toBeLessThanOrEqual(120);
      expect(boundedString).toContain('[truncated]');

      const cyclic: Record<string, unknown> = { ok: 'yes\x00!' };
      cyclic.self = cyclic;
      Object.defineProperty(cyclic, 'boom', {
        enumerable: true,
        get() {
          throw new Error('getter exploded');
        },
      });
      const safe = sanitizeToolOutput(cyclic) as Record<string, unknown>;
      expect(safe.ok).toBe('yes!');
      expect(safe.self).toBe('[circular]');
      expect(safe.boom).toBe('[unreadable]');

      const oversizedObj = {
        items: Array.from({ length: 50 }, (_, i) => `item-${i}-${'x'.repeat(20)}`),
      };
      const boundedObj = sanitizeToolOutput(oversizedObj, 150) as {
        _truncated: boolean;
        originalLength: number;
        preview: string;
      };
      expect(boundedObj._truncated).toBe(true);
      expect(boundedObj.originalLength).toBeGreaterThan(150);
      expect(boundedObj.preview.length).toBe(150);
    });
  });
});
