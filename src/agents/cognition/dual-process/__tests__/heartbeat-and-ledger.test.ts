import { EventEmitter } from 'events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  HeartbeatThinker,
  MAX_CONCURRENT_THINKER_SLOTS,
  type SpeculativePlanItem,
} from '../heartbeat-thinker.js';
import {
  assertReadOnlyTool,
  executeReadOnlyGuarded,
  ReadOnlyToolViolationError,
} from '../read-only-guard.js';
import { installDualProcessCognition } from '../runtime.js';
import { TurnPreparationLedger } from '../turn-preparation-ledger.js';

describe('Read-only guard, Heartbeat Thinker & TurnPreparationLedger', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('hard read-only guard rejects mutating, unmarked, and non-allowlisted tools', async () => {
    const mutatingSpy = vi.fn(async () => ({
      summary: 'mutated',
      confidence: 1,
      provenanceRef: 'x',
    }));

    expect(() => assertReadOnlyTool({ name: 'sendEmail', readOnly: true })).toThrow(
      ReadOnlyToolViolationError
    );
    expect(() =>
      assertReadOnlyTool({ name: 'readCalendar', readOnly: true, mutating: true })
    ).toThrow(ReadOnlyToolViolationError);
    expect(() => assertReadOnlyTool({ name: 'readCalendar', readOnly: false })).toThrow(
      ReadOnlyToolViolationError
    );
    expect(() => assertReadOnlyTool({ name: 'customUnknownTool', readOnly: true })).toThrow(
      ReadOnlyToolViolationError
    );

    await expect(
      executeReadOnlyGuarded(
        { name: 'deleteCalendarEvent', readOnly: true },
        mutatingSpy,
        new AbortController().signal
      )
    ).rejects.toThrow(ReadOnlyToolViolationError);
    expect(mutatingSpy).not.toHaveBeenCalled();

    const ledger = new TurnPreparationLedger({ sessionId: 'sess-ro' });
    const thinker = new HeartbeatThinker({
      sessionId: 'sess-ro',
      ledger,
      executor: mutatingSpy,
      planner: (): readonly SpeculativePlanItem[] => [
        { spec: { name: 'sendEmail', readOnly: true }, domain: 'email', queryHint: 'send draft' },
      ],
    });
    thinker.onPartialTranscript('Please check my email from Mia right now', 1);
    await expect(thinker.tick()).rejects.toThrow(ReadOnlyToolViolationError);
    expect(mutatingSpy).not.toHaveBeenCalled();
    thinker.dispose();
  });

  it('enforces Delta=600ms cadence, K<=3 concurrent slots, and >=50% pre-EOT speculative coverage', async () => {
    expect(DEFAULT_HEARTBEAT_INTERVAL_MS).toBe(600);
    expect(MAX_CONCURRENT_THINKER_SLOTS).toBe(3);

    let peakConcurrent = 0;
    let activeNow = 0;
    const ledger = new TurnPreparationLedger({ sessionId: 'sess-k3', maxConcurrentSlots: 3 });
    const pendingResolvers: Array<() => void> = [];

    const thinker = new HeartbeatThinker({
      sessionId: 'sess-k3',
      ledger,
      intervalMs: 600,
      maxConcurrentSlots: 5, // capped internally at 3
      executor: async (req) => {
        activeNow++;
        peakConcurrent = Math.max(peakConcurrent, activeNow);
        await new Promise<void>((resolve) => {
          pendingResolvers.push(resolve);
        });
        activeNow--;
        return {
          summary: `Read-only ${req.domain} snapshot for Sam Rivera`,
          confidence: 0.9,
          provenanceRef: `${req.toolName}#1`,
        };
      },
    });

    thinker.onPartialTranscript(
      'Check my calendar for tomorrow, the number for Dana Reyes, and remember what I said about the garden move',
      1
    );
    const dispatched = await thinker.tick();
    expect(dispatched).toBe(3);
    expect(peakConcurrent).toBeLessThanOrEqual(3);
    expect(ledger.activeSlotCount(1)).toBe(3);

    pendingResolvers.forEach((fn) => fn());
    await thinker.settleInFlight();

    const eot = thinker.onEndOfTurn(
      'Check my calendar for tomorrow, the number for Dana Reyes, and remember what I said about the garden move please.'
    );
    expect(eot.validated.length).toBe(3);
    thinker.dispose();

    // Multi-clause turns achieve >= 50% pre-EOT speculative coverage.
    const multiClauseTurns = [
      {
        partial: 'Hey check my calendar for meetings tomorrow',
        final: 'Hey check my calendar for meetings tomorrow afternoon.',
      },
      {
        partial: 'Did Mia send an email about the budget',
        final: 'Did Mia send an email about the budget spreadsheet?',
      },
      {
        partial: 'What tasks are on my list today',
        final: 'What tasks are on my list today before dinner?',
      },
      {
        partial: 'Remember when we talked about Biscuit earlier',
        final: 'Remember when we talked about Biscuit earlier this week?',
      },
    ];
    let covered = 0;
    const covLedger = new TurnPreparationLedger({ sessionId: 'sess-cov' });
    const covThinker = new HeartbeatThinker({
      sessionId: 'sess-cov',
      ledger: covLedger,
      executor: async (req) => ({
        summary: `Snapshot ${req.domain}`,
        confidence: 0.88,
        provenanceRef: `${req.toolName}#cov`,
      }),
    });
    for (let i = 0; i < multiClauseTurns.length; i++) {
      covThinker.onPartialTranscript(multiClauseTurns[i].partial, i + 1);
      await covThinker.tick();
      await covThinker.settleInFlight();
      const res = covThinker.onEndOfTurn(multiClauseTurns[i].final);
      if (res.validated.length > 0) covered++;
    }
    expect(covered / multiClauseTurns.length).toBeGreaterThanOrEqual(0.5);
    covThinker.dispose();
  });

  it('validates against EOT transcript and discards diverged/pivoted stale speculative results', async () => {
    const ledger = new TurnPreparationLedger({ sessionId: 'sess-diverge' });
    const slotA = ledger.register({
      turnNumber: 1,
      toolName: 'readCalendar',
      domain: 'calendar',
      partialTranscript: 'Check my calendar for tomorrow dentist appointment',
    });
    expect(slotA).not.toBeNull();
    ledger.complete(slotA!.id, {
      summary: 'Dentist at 2pm tomorrow',
      confidence: 0.91,
      provenanceRef: 'cal#42',
    });

    // Caller pivots mid-utterance -> stale calendar result must be discarded!
    const pivotResult = ledger.validateAtEot(
      1,
      'Check my calendar for tomorrow dentist appointment, actually never mind tell me the weather in Denver.'
    );
    expect(pivotResult.validated).toHaveLength(0);
    expect(pivotResult.discardedIds).toContain(slotA!.id);
    expect(ledger.getValidatedHits(1)).toHaveLength(0);

    // Complete topic replacement -> also discarded!
    const slotB = ledger.register({
      turnNumber: 2,
      toolName: 'getFinanceSnapshot',
      domain: 'finance',
      partialTranscript: 'Look up my savings balance and rent expenses',
    });
    ledger.complete(slotB!.id, {
      summary: 'Savings balance snapshot',
      confidence: 0.9,
      provenanceRef: 'fin#9',
    });
    const topicShift = ledger.validateAtEot(2, 'Let us walk Biscuit to the park after dinner.');
    expect(topicShift.validated).toHaveLength(0);
    expect(topicShift.discardedIds).toContain(slotB!.id);
    expect(ledger.getValidatedHits(2)).toHaveLength(0);
  });

  it('aborts in-flight speculative jobs immediately on Loop-1 crisis-abort event', async () => {
    const session = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const abortedSpy = vi.fn();
    let startedResolve: (() => void) | null = null;
    const started = new Promise<void>((r) => {
      startedResolve = r;
    });

    const handle = installDualProcessCognition({
      session,
      sessionId: 'sess-abort',
      cleanupFunctions: cleanups,
      env: { DUAL_PROCESS_COGNITION: 'on', HEARTBEAT_SPECULATIVE_THINKER: 'on' },
      executor: async (_req, signal) => {
        startedResolve?.();
        return new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            abortedSpy();
            resolve(null);
          });
        });
      },
    });
    expect(handle).not.toBeNull();

    handle!.onTranscript('Check my calendar for meetings tomorrow morning', false);
    const heartbeat = handle!.getHeartbeat()!;
    const tickPromise = heartbeat.tick();
    await started;

    session.emit('crisis_gate_decision', { action: 'replace' });
    expect(abortedSpy).toHaveBeenCalledTimes(1);
    await tickPromise;
    await heartbeat.settleInFlight();

    expect(handle!.getLedgerStats().aborted).toBeGreaterThanOrEqual(1);
    expect(handle!.getLedgerStats().activeSlots).toBe(0);

    cleanups.forEach((fn) => fn());
  });

  it('preserves byte-identical flag-off parity when both flags are off', () => {
    const session = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const handle = installDualProcessCognition({
      session,
      sessionId: 'sess-off',
      cleanupFunctions: cleanups,
      env: {},
    });
    expect(handle).toBeNull();
    expect(session.listenerCount('crisis_gate_decision')).toBe(0);
    expect(cleanups).toHaveLength(0);
  });
});
