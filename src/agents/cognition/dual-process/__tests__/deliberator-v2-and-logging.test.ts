import { EventEmitter } from 'events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import { Deliberator, setDeliberator } from '../../../personas/deliberation.js';
import type { Line } from '../../../personas/director-notes.js';
import {
  attachDeliberatorAbort,
  deliberatorV2AsyncEnabled,
  type ReadOnlyContextLookup,
} from '../deliberator-v2.js';
import { injectAtClauseBoundary } from '../insight-envelope.js';
import { assertReadOnlyTool, ReadOnlyToolViolationError } from '../read-only-guard.js';
import { installDualProcessCognition } from '../runtime.js';

const WEIGHTY_TURN: Line[] = [
  {
    speaker: 'user',
    text: 'I am torn and worried about whether I should relocate for this new offer or stay near Mia and Biscuit.',
  },
  { speaker: 'ferni', text: 'That is a real crossroads. What pulls hardest on you right now?' },
];

describe('Async System-2 Deliberator v2, Clause-Boundary Injection & Zero-PII Logging', () => {
  beforeEach(() => {
    logRecords.length = 0;
  });

  it('removes 80-token & 3-turn caps, runs read-only lookups, and emits <=120-token envelopes', async () => {
    const lookupSpy = vi.fn(async () => ({
      refId: 'onto-sam-7',
      summary: 'Prior commitment to review family schedule before deciding on relocation.',
    }));
    const lookups: readonly ReadOnlyContextLookup[] = [
      { spec: { name: 'readOntologyContext', readOnly: true }, run: lookupSpy },
    ];
    let seenPrompt = '';
    const longInsight =
      'You mentioned feeling pulled between career growth and staying close to family; weighing both honestly before Friday could ease the pressure.';

    const deliberator = new Deliberator({
      sessionId: 'sess-s2',
      v2Async: true,
      readOnlyLookups: lookups,
      think: async (_sys, prompt) => {
        seenPrompt = prompt;
        return {
          text: JSON.stringify({
            kind: 'connection',
            note: longInsight,
            confidence: 0.87,
            whyNow: 'Ties prior commitment to today',
            doNotUseIf: 'they want to change subjects',
          }),
          usage: { promptTokenCount: 120, candidatesTokenCount: 45 },
        };
      },
    });

    // Turn 1: runs read-only lookup and builds <=120-token provenance-tagged envelope
    await deliberator.observe(WEIGHTY_TURN, null);
    expect(lookupSpy).toHaveBeenCalledTimes(1);
    expect(seenPrompt).toContain('Read-only ontology/context lookups');
    const envelope = deliberator.peekEnvelope();
    expect(envelope).not.toBeNull();
    expect(envelope!.tokenCount).toBeLessThanOrEqual(120);
    expect(envelope!.confidence).toBe(0.87);
    expect(envelope!.provenance.every((p) => p.readOnly)).toBe(true);
    expect(envelope!.provenance.map((p) => p.source)).toEqual([
      'deliberator_v2',
      'readOntologyContext',
    ]);

    // Clause-boundary injection (SALMONN-duo pattern)
    const injected = injectAtClauseBoundary(
      'I hear how much this weighs on you, and it makes sense that you are taking it slowly.',
      envelope!
    );
    expect(injected.boundaryFound).toBe(true);
    expect(injected.beforeBoundary).toContain(',');
    expect(injected.injectedNote).toContain('conf=0.87');
    expect(injected.injectedNote).toContain('readOntologyContext:onto-sam-7');

    // Offered immediately on turn 1, and ALSO allowed on the very next turn (no SPACING_TURNS=3 bottleneck!)
    const note1 = deliberator.noteFor('Still weighing the move.', false);
    expect(note1).toContain('src=');
    await deliberator.observe(WEIGHTY_TURN, null);
    const note2 = deliberator.noteFor('What if I wait a week?', false);
    expect(note2.length).toBeGreaterThan(0);
  });

  it('aborts in-flight Deliberator v2 immediately on Loop-1 crisis-abort event', async () => {
    const session = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const abortedSpy = vi.fn();
    let thinkCalls = 0;
    let startedResolve: (() => void) | null = null;
    const started = new Promise<void>((r) => {
      startedResolve = r;
    });

    const deliberator = new Deliberator({
      sessionId: 'sess-s2-abort',
      v2Async: true,
      timeoutMs: 60_000,
      think: async (_sys, _prompt, signal) => {
        thinkCalls++;
        startedResolve?.();
        return new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            abortedSpy();
            resolve({ text: '' });
          });
        });
      },
    });
    attachDeliberatorAbort(session, () => deliberator.hold(), cleanups);

    const observePromise = deliberator.observe(WEIGHTY_TURN, null);
    await started;
    const emitAt = performance.now();
    session.emit('crisis_gate_decision', { action: 'guide' });
    expect(abortedSpy).toHaveBeenCalledTimes(1);
    await observePromise;
    expect(performance.now() - emitAt).toBeLessThan(200);

    expect(deliberator.peekEnvelope()).toBeNull();
    expect(deliberator.noteFor('Anything there?', false)).toBe('');
    // Post-abort hold blocks immediate re-deliberation on the following turn.
    await deliberator.observe(WEIGHTY_TURN, null);
    expect(thinkCalls).toBe(1);
    cleanups.forEach((fn) => fn());
  });

  it('preserves flag-off legacy parity when DELIBERATOR_V2_ASYNC is off', async () => {
    expect(deliberatorV2AsyncEnabled({})).toBe(false);
    expect(deliberatorV2AsyncEnabled({ DELIBERATOR_V2_ASYNC: 'off' })).toBe(false);
    expect(deliberatorV2AsyncEnabled({ DELIBERATOR_V2_ASYNC: 'on' })).toBe(true);

    const legacy = new Deliberator({
      sessionId: 'sess-legacy',
      think: async () => ({
        text: JSON.stringify({
          kind: 'insight',
          note: 'You keep coming back to how much family closeness matters.',
          confidence: 0.85,
          whyNow: 'Core tension',
          doNotUseIf: 'they switched topics',
        }),
      }),
    });
    await legacy.observe(WEIGHTY_TURN, null);
    expect(legacy.peekEnvelope()).toBeNull();
    const first = legacy.noteFor('Tell me what you think.', false);
    expect(first).toContain('On your mind');
    // Legacy SPACING_TURNS=3 blocks immediate re-deliberation on turn 2
    await legacy.observe(WEIGHTY_TURN, null);
    expect(legacy.noteFor('And another thought?', false)).toBe('');
  });

  it('emits >=1 log hit per logger module and leaks zero PII tokens across all 8 modules', async () => {
    const session = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const piiText =
      'I am Sam Rivera at 555-0142 and I am torn and worried about checking my calendar and email sam.rivera@example.com before deciding whether to relocate near Mia and Biscuit.';

    const deliberator = new Deliberator({
      sessionId: 'sess-pii-audit',
      v2Async: true,
      readOnlyLookups: [
        {
          spec: { name: 'readOntologyContext', readOnly: true },
          run: async () => ({ refId: 'onto-1', summary: 'Non-PII ontology hint for Sam Rivera' }),
        },
      ],
      think: async () => ({
        text: JSON.stringify({
          kind: 'reframe',
          note: 'Focusing on one clear decision at a time can calm the rush.',
          confidence: 0.88,
          whyNow: 'Helpful perspective',
          doNotUseIf: 'they want quick facts',
        }),
      }),
    });
    setDeliberator(session, deliberator);
    await deliberator.observe(
      [
        { speaker: 'user', text: piiText },
        { speaker: 'ferni', text: 'Let me check that for you.' },
      ],
      null
    );

    const handle = installDualProcessCognition({
      session,
      sessionId: 'sess-pii-audit',
      cleanupFunctions: cleanups,
      env: { DUAL_PROCESS_COGNITION: 'on', HEARTBEAT_SPECULATIVE_THINKER: 'on' },
      executor: async (req) => ({
        summary: `Read-only ${req.domain} hit`,
        confidence: 0.9,
        provenanceRef: `${req.toolName}#pii`,
      }),
    });

    handle!.onTranscript(piiText, false);
    await handle!.getHeartbeat()!.tick();
    await handle!.getHeartbeat()!.settleInFlight();
    await handle!.onFinalTranscript(piiText, 'Sure, let me look into that for you.');

    expect(() => assertReadOnlyTool({ name: 'sendEmail', readOnly: true })).toThrow(
      ReadOnlyToolViolationError
    );

    const expectedModules = [
      'SinglePassClassifier',
      'ReadOnlyToolGuard',
      'TurnPreparationLedger',
      'KnowledgeBoundaryRouter',
      'System2InsightEnvelope',
      'HeartbeatThinker',
      'DeliberatorV2',
      'DualProcessRuntime',
    ];
    for (const mod of expectedModules) {
      const hits = logRecords.filter((r) => r.module === mod);
      expect(hits.length, `expected >= 1 log hit for ${mod}`).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(logRecords);
    for (const piiToken of ['Sam Rivera', 'Mia', '555-0142', 'sam.rivera@example.com', 'Biscuit']) {
      expect(serialized, `PII token leaked in logs: ${piiToken}`).not.toContain(piiToken);
    }

    cleanups.forEach((fn) => fn());
    setDeliberator(session, null);
  });
});
