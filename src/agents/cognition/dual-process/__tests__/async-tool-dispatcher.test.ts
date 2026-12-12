import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AsyncToolDispatcher, nonBlockingAsyncToolsEnabled } from '../async-tool-dispatcher.js';
import { LOOP1_SAFETY_ABORT_EVENT } from '../deliberator-v2.js';
import { installNonBlockingToolsAndBridge } from '../non-blocking-wiring.js';
import { buildIdempotencyKey, partitionMidCallTool } from '../tool-partition.js';

function delayedTool(ms: number, summary: string, refId: string) {
  return (signal: AbortSignal) =>
    new Promise<{ summary: string; confidence: number; refId: string }>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('aborted'));
        return;
      }
      const timer = setTimeout(() => resolve({ summary, confidence: 0.92, refId }), ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        },
        { once: true }
      );
    });
}

describe('Non-Blocking Mid-Call Tool Partitioning & Fault-Injection Call Simulator', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('preserves byte-identical flag-off behavior when flags are off', () => {
    expect(nonBlockingAsyncToolsEnabled({})).toBe(false);
    expect(nonBlockingAsyncToolsEnabled({ NON_BLOCKING_ASYNC_TOOLS: 'off' })).toBe(false);
    expect(nonBlockingAsyncToolsEnabled({ NON_BLOCKING_ASYNC_TOOLS: 'on' })).toBe(true);

    const installed = installNonBlockingToolsAndBridge({
      session: new EventEmitter(),
      sessionId: 'sess-flag-off',
      cleanupFunctions: [],
      env: {},
    });
    expect(installed).toBeNull();
  });

  it('partitions registered mid-call tools into inline (<350ms) vs async background (>=350ms)', () => {
    expect(partitionMidCallTool({ toolName: 'getWeather' })).toBe('INLINE');
    expect(partitionMidCallTool({ toolName: 'lookupContact' })).toBe('INLINE');
    expect(partitionMidCallTool({ toolName: 'quickTimer', estimatedLatencyMs: 120 })).toBe(
      'INLINE'
    );

    expect(partitionMidCallTool({ toolName: 'webSearch' })).toBe('ASYNC_BACKGROUND');
    expect(partitionMidCallTool({ toolName: 'multiCalendarSearch' })).toBe('ASYNC_BACKGROUND');
    expect(partitionMidCallTool({ toolName: 'setupOutboundCall' })).toBe('ASYNC_BACKGROUND');
    expect(partitionMidCallTool({ toolName: 'deepAnalysis' })).toBe('ASYNC_BACKGROUND');
    expect(partitionMidCallTool({ toolName: 'customSlowQuery', estimatedLatencyMs: 350 })).toBe(
      'ASYNC_BACKGROUND'
    );
  });

  it('fault-injection simulator (3s-8s delays): 0 dead-air stalls >500ms', async () => {
    const dispatcher = new AsyncToolDispatcher({ sessionId: 'sess-sim-dead-air' });

    const fastRes = await dispatcher.dispatch({
      toolName: 'getWeather',
      args: { city: 'Austin' },
      turnNumber: 1,
      estimatedLatencyMs: 80,
      execute: async () => ({ summary: 'Clear 72F in Austin.', refId: 'wx-1' }),
    });
    expect(fastRes.mode).toBe('INLINE');
    expect(fastRes.deadAirMs).toBeLessThanOrEqual(500);

    const slowTools = [
      { toolName: 'webSearch', delayMs: 4000, args: { query: 'quiet trails Austin' } },
      { toolName: 'multiCalendarSearch', delayMs: 6000, args: { range: 'next_week' } },
      { toolName: 'deepAnalysis', delayMs: 8000, args: { topic: 'budget_review' } },
    ];

    const stallsOver500ms: number[] = [];
    for (const [idx, item] of slowTools.entries()) {
      const dispatchPromise = dispatcher.dispatch({
        toolName: item.toolName,
        args: item.args,
        turnNumber: idx + 2,
        estimatedLatencyMs: item.delayMs,
        execute: delayedTool(item.delayMs, `Finished ${item.toolName} cleanly.`, `ref-${idx}`),
      });
      await vi.advanceTimersByTimeAsync(item.delayMs);
      const res = await dispatchPromise;
      if (res.deadAirMs > 500) stallsOver500ms.push(res.deadAirMs);
      expect(res.mode).toBe('ASYNC_BACKGROUND');
      expect(res.conversationalHandle).toBeTruthy();
      expect(res.deadAirMs).toBeLessThanOrEqual(500);
    }

    expect(stallsOver500ms).toEqual([]);
    await dispatcher.settleInFlight();
  });

  it('enforces strict idempotency keys on "say that again?" retries while handle is in-flight', async () => {
    const dispatcher = new AsyncToolDispatcher({ sessionId: 'sess-idempotency' });
    const executeSpy = vi.fn(
      delayedTool(5000, 'Found three open dentist slots next Tuesday.', 'cal-slot-1')
    );

    const keyA = buildIdempotencyKey('sess-idempotency', 'multiCalendarSearch', {
      b: 'Tue',
      a: 'dentist',
    });
    const keyB = buildIdempotencyKey('sess-idempotency', 'multiCalendarSearch', {
      a: 'dentist',
      b: 'Tue',
    });
    expect(keyA).toBe(keyB);

    const first = await dispatcher.dispatch({
      toolName: 'multiCalendarSearch',
      args: { a: 'dentist', b: 'Tue' },
      turnNumber: 1,
      execute: executeSpy,
    });
    expect(first.status).toBe('in_flight');
    expect(first.deduplicated).toBe(false);

    // Caller says "say that again?" after 1.5s while the 5s tool is still in-flight
    await vi.advanceTimersByTimeAsync(1500);
    const retry = await dispatcher.dispatch({
      toolName: 'multiCalendarSearch',
      args: { b: 'Tue', a: 'dentist' },
      turnNumber: 2,
      execute: executeSpy,
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.handleId).toBe(first.handleId);
    expect(executeSpy).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4000);
    await dispatcher.settleInFlight();
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(dispatcher.stats().deduplicated).toBe(1);
  });

  it('fuses out-of-order callbacks at natural clause boundary even when caller speaks during return', async () => {
    const dispatcher = new AsyncToolDispatcher({ sessionId: 'sess-ooo-fusion' });

    const slowHandle = await dispatcher.dispatch({
      toolName: 'deepAnalysis',
      args: { scope: 'quarterly_goals' },
      turnNumber: 1,
      execute: delayedTool(7000, 'Quarterly goal review shows strong morning momentum.', 'da-7s'),
    });
    const fasterHandle = await dispatcher.dispatch({
      toolName: 'webSearch',
      args: { query: 'local bakery hours' },
      turnNumber: 1,
      execute: delayedTool(3000, 'The corner bakery stays open until 6pm.', 'ws-3s'),
    });

    // Caller starts speaking before the 3s tool completes
    dispatcher.setCallerSpeaking(true);
    await vi.advanceTimersByTimeAsync(3500);

    // 3s tool finished while caller was speaking: MUST be buffered, never dropped, never barging
    expect(dispatcher.pendingCallbackCount()).toBe(1);
    expect(
      dispatcher.drainCallbacksAtClauseBoundary('I hear you, let us keep walking through this.')
    ).toBeNull();

    // Caller continues speaking through the 7s tool completion too
    await vi.advanceTimersByTimeAsync(4000);
    await dispatcher.settleInFlight();
    expect(dispatcher.pendingCallbackCount()).toBe(2);

    // Caller yields floor; Loop 1 fuses both out-of-order results at the next clause boundary
    dispatcher.setCallerSpeaking(false);
    const fused = dispatcher.drainCallbacksAtClauseBoundary(
      'That sounds like a good plan, and we can wrap up the details next.'
    );
    expect(fused).not.toBeNull();
    expect(fused!.boundaryFound).toBe(true);
    expect(fused!.beforeBoundary).toContain(',');
    // Out-of-order completion order: 3s webSearch arrived before 7s deepAnalysis
    expect(fused!.fusedHandleIds).toEqual([fasterHandle.handleId, slowHandle.handleId]);
    expect(fused!.arrivedWhileCallerSpeakingCount).toBe(2);
    expect(fused!.injectedNotes[0]).toContain('ws-3s');
    expect(fused!.injectedNotes[1]).toContain('da-7s');
    expect(dispatcher.pendingCallbackCount()).toBe(0);
  });

  it('aborts in-flight background tools cleanly on Loop-1 safety-abort event', async () => {
    const session = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const installed = installNonBlockingToolsAndBridge({
      session,
      sessionId: 'sess-safety-abort',
      cleanupFunctions: cleanups,
      env: { NON_BLOCKING_ASYNC_TOOLS: 'on', MIND_PACED_SPEAKING_BRIDGE: 'on' },
    });
    expect(installed?.dispatcher).not.toBeNull();

    let observedAbort = false;
    await installed!.dispatcher!.dispatch({
      toolName: 'setupOutboundCall',
      args: { venue: 'Oak Street Clinic' },
      turnNumber: 1,
      execute: (signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            observedAbort = true;
            resolve({ summary: 'Late result must never inject.', refId: 'late-1' });
          });
        }),
    });

    expect(installed!.dispatcher!.hasInFlightTools()).toBe(true);
    session.emit(LOOP1_SAFETY_ABORT_EVENT, { action: 'guide' });
    await installed!.dispatcher!.settleInFlight();

    expect(observedAbort).toBe(true);
    expect(installed!.dispatcher!.hasInFlightTools()).toBe(false);
    expect(installed!.dispatcher!.pendingCallbackCount()).toBe(0);
    expect(installed!.dispatcher!.drainCallbacksAtClauseBoundary('Sure, here.')).toBeNull();

    cleanups.forEach((fn) => fn());
  });
});
