import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../../utils/safe-logger.js', () => {
  const make = (mod: string) => {
    const push =
      (level: string) =>
      (...args: unknown[]) => {
        logRecords.push({ module: mod, level, args });
      };
    return {
      debug: push('debug'),
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
      child: (childBindings?: { module?: string }) => make(childBindings?.module ?? mod),
    };
  };
  return {
    createLogger: (bindings: string | { module?: string }) =>
      make(typeof bindings === 'string' ? bindings : (bindings?.module ?? 'unknown')),
    getLogger: () => make('root'),
  };
});

import {
  mindPacedSpeakingBridgeEnabled,
  resolveMindPacedHedgeMs,
} from '../../../model-provider/after-tool-hedge.js';
import { buildCascadeHedge } from '../../../model-provider/cartesia-cascade.js';
import { createToolWait } from '../../../multi-agent/never-silent-tool-wait.js';
import { AsyncToolDispatcher } from '../async-tool-dispatcher.js';
import { MindPacedBridge } from '../mind-paced-bridge.js';
import {
  hasActiveMindPacedBridge,
  installNonBlockingToolsAndBridge,
} from '../non-blocking-wiring.js';

describe('Mind-Paced Speaking Bridge, Cascade/ToolWait Coordination & Zero-PII Logging', () => {
  beforeEach(() => {
    logRecords.length = 0;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('maintains byte-identical flag-off parity with cartesia-cascade.ts and tightens hedge when on', () => {
    expect(mindPacedSpeakingBridgeEnabled({})).toBe(false);
    expect(mindPacedSpeakingBridgeEnabled({ MIND_PACED_SPEAKING_BRIDGE: 'on' })).toBe(true);

    expect(resolveMindPacedHedgeMs({}, undefined)).toBeUndefined();
    expect(resolveMindPacedHedgeMs({}, 500)).toBe(500);
    expect(buildCascadeHedge({})?.afterToolHedgeMs).toBeUndefined();

    const withBridge = buildCascadeHedge({ MIND_PACED_SPEAKING_BRIDGE: 'on' });
    expect(withBridge?.afterToolHedgeMs).toBe(350);
    expect(withBridge?.afterToolHedgeMs).toBeLessThan(400);

    const withBoth = buildCascadeHedge({
      LOOKUP_BRIDGE: 'on',
      MIND_PACED_SPEAKING_BRIDGE: 'on',
    });
    expect(withBoth?.afterToolHedgeMs).toBe(350);
  });

  it('decouples background CoT/tool formulation from streaming articulation (<400ms turn latency)', async () => {
    let clockMs = 1000;
    const now = () => clockMs;
    const dispatcher = new AsyncToolDispatcher({ sessionId: 'sess-mind-paced', now });
    const bridge = new MindPacedBridge({
      sessionId: 'sess-mind-paced',
      dispatcher,
      turnLatencyBudgetMs: 400,
      now,
    });

    const handle = await dispatcher.dispatch({
      toolName: 'webSearch',
      args: { query: 'quiet hiking trails near cedar park' },
      turnNumber: 1,
      execute: () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ summary: 'Brushy Creek Trail is quiet before 9am.', refId: 'trail-1' }),
            3500
          );
        }),
    });
    expect(handle.mode).toBe('ASYNC_BACKGROUND');

    // Articulation starts within 140ms (<400ms budget) using ConvFill bridge while CoT + tool run
    const turnEndedAtMs = clockMs;
    clockMs += 140;
    const start = bridge.beginTurnArticulation({
      turnNumber: 1,
      turnEndedAtMs,
      initialLeadIn: handle.conversationalHandle,
    });
    expect(start.pacingMode).toBe('convfill_bridge');
    expect(start.firstArticulationMs).toBe(140);
    expect(start.withinTurnBudget).toBe(true);

    // Background CoT streams segments continuously while 3.5s tool finishes
    bridge.pushFormulationSegment({
      turnNumber: 1,
      text: 'I can also factor in whether you want shade for Biscuit.',
      source: 'cot',
    });
    await vi.advanceTimersByTimeAsync(3600);
    await dispatcher.settleInFlight();

    const frame = bridge.advanceArticulation(
      'Let me pull a couple quiet options for you, and we can compare drive times.'
    );
    expect(frame.spokenSegments).toHaveLength(1);
    expect(frame.callbackFusion).not.toBeNull();
    expect(frame.callbackFusion!.boundaryFound).toBe(true);
    expect(frame.callbackFusion!.fusedHandleIds).toEqual([handle.handleId]);
    expect(bridge.stats().maxFirstArticulationMs).toBeLessThan(400);
    expect(bridge.stats().maxDeadAirMs).toBeLessThanOrEqual(500);
  });

  it('coordinates cleanly with never-silent-tool-wait.ts to avoid double-speaking', async () => {
    const session = Object.assign(new EventEmitter(), {
      agentState: 'listening',
      userState: 'listening',
      say: vi.fn(),
    });
    const cleanups: Array<() => void> = [];
    const installed = installNonBlockingToolsAndBridge({
      session,
      sessionId: 'sess-tool-wait-coord',
      cleanupFunctions: cleanups,
      env: { NON_BLOCKING_ASYNC_TOOLS: 'on', MIND_PACED_SPEAKING_BRIDGE: 'on' },
    });

    const waitLogs: Array<Record<string, unknown>> = [];
    const wait = createToolWait({
      session,
      mode: 'on',
      waitMs: 5000,
      bridgeActive: () => hasActiveMindPacedBridge(session),
      log: (fields) => waitLogs.push(fields),
    });

    // Dispatch an async tool: MindPacedBridge owns the conversational handle
    let finishTool: (() => void) | null = null;
    await installed!.dispatcher!.dispatch({
      toolName: 'multiCalendarSearch',
      args: { window: 'this_week' },
      turnNumber: 1,
      execute: () =>
        new Promise((resolve) => {
          finishTool = () => resolve({ summary: 'Thursday 2pm is open.', refId: 'cal-9' });
        }),
    });

    expect(hasActiveMindPacedBridge(session)).toBe(true);
    wait.start();
    await vi.advanceTimersByTimeAsync(12_000);
    // never-silent-tool-wait deferred cleanly while async handle/bridge was active
    expect(session.say).not.toHaveBeenCalled();
    expect(waitLogs).toEqual([]);

    // Once the tool resolves and no async bridge is active, wait stays clean when ended
    finishTool!();
    await installed!.dispatcher!.settleInFlight();
    expect(hasActiveMindPacedBridge(session)).toBe(false);
    wait.end();
    cleanups.forEach((fn) => fn());
  });

  it('emits >=1 log hit per logger module and leaks zero PII tokens', async () => {
    const pii = {
      name: 'Sam Rivera',
      phone: '555-0148',
      email: 'sam.rivera@example.com',
      family: 'Mia',
      pet: 'Biscuit',
    };
    const dispatcher = new AsyncToolDispatcher({ sessionId: 'sess-pii-zero' });
    const bridge = new MindPacedBridge({ sessionId: 'sess-pii-zero', dispatcher });

    const first = await dispatcher.dispatch({
      toolName: 'webSearch',
      args: {
        caller: pii.name,
        phone: pii.phone,
        email: pii.email,
        note: `Find vet near ${pii.family} for ${pii.pet}`,
      },
      turnNumber: 1,
      execute: async () => ({
        summary: `Vet options for ${pii.name} (${pii.phone}, ${pii.email}) and ${pii.pet} with ${pii.family}.`,
        refId: 'vet-1',
      }),
    });
    // Trigger dedup log path as well
    await dispatcher.dispatch({
      toolName: 'webSearch',
      args: {
        caller: pii.name,
        phone: pii.phone,
        email: pii.email,
        note: `Find vet near ${pii.family} for ${pii.pet}`,
      },
      turnNumber: 1,
      execute: async () => ({ summary: 'unused', refId: 'vet-dup' }),
    });

    bridge.beginTurnArticulation({ turnNumber: 1, initialLeadIn: first.conversationalHandle });
    bridge.pushFormulationSegment({
      turnNumber: 1,
      text: `Checking for ${pii.name} and ${pii.pet}.`,
    });
    await dispatcher.settleInFlight();
    bridge.advanceArticulation(`Sure ${pii.name}, let me share what came back.`);

    for (const mod of ['AsyncToolDispatcher', 'MindPacedBridge']) {
      const hits = logRecords.filter((r) => r.module === mod);
      expect(hits.length, `expected >= 1 log hit for ${mod}`).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(logRecords);
    for (const token of Object.values(pii)) {
      expect(serialized, `PII token leaked in logs: ${token}`).not.toContain(token);
    }
  });
});
