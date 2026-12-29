/**
 * HEARTBEAT_SPECULATIVE_THINKER with real lookups: the rules planner names real read-only tools
 * with the arguments the reply model would pass, one turn starts at most four, the executor runs
 * the call's own loaded tool with the call's user data and never during a crisis, and the turn
 * ends when the caller's words are committed, not at each STT final. Names and words are invented.
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SinglePassTurnClassification } from '../../../../understanding/index.js';
import {
  noteCrisisVerdictPending,
  signalCrisisDecision,
} from '../../../safety/crisis-gate-signal.js';
import { HeartbeatThinker } from '../heartbeat-thinker.js';
import { installDualProcessCognition } from '../runtime.js';
import { callToolsExecutor } from '../speculative-executor.js';
import { planSpeculativeLookups } from '../speculative-plan.js';
import { TurnPreparationLedger } from '../turn-preparation-ledger.js';

const hinted = (...lookupHints: string[]): SinglePassTurnClassification =>
  ({ lookupHints }) as unknown as SinglePassTurnClassification;

const plan = (
  text: string,
  ...hints: string[]
): Array<[string, Record<string, string> | undefined]> =>
  planSpeculativeLookups(hinted(...hints), text).map((i) => [i.spec.name, i.args]);

afterEach(() => {
  vi.useRealTimers();
});

describe('think-ahead planner', () => {
  it('names real tools with the arguments the model would pass', () => {
    expect(plan("what's on my calendar today", 'calendar')).toEqual([['getCalendarToday', {}]]);
    expect(plan('am I free on Thursday', 'calendar')).toEqual([['getCalendarWeek', {}]]);
    expect(
      plan("can you find Dana Reyes's number, I mean the number for Dana Reyes", 'contacts')
    ).toEqual([['getContactInfo', { name: 'Dana Reyes' }]]);
    expect(plan('do you remember what I said about the garden move')).toEqual([
      ['recallFromMemory', { topic: 'i said about the garden move' }],
    ]);
    expect(plan('so my sister Priya called again')).toEqual([
      ['recallFromMemory', { topic: 'Priya' }],
    ]);
  });

  it('reads no email or money, however the turn is hinted', () => {
    expect(plan('did Mia reply to my email about the budget', 'email', 'finance')).toEqual([]);
  });
});

describe('think-ahead thinker', () => {
  it('starts at most four lookups in one turn, however many asks come', async () => {
    const ledger = new TurnPreparationLedger({ sessionId: 'sess-cap' });
    const executor = vi.fn(async () => ({ summary: 'ok', confidence: 1, provenanceRef: 'x' }));
    let asked = 0;
    const thinker = new HeartbeatThinker({
      sessionId: 'sess-cap',
      ledger,
      executor,
      // A new ask at every beat, so only the per-turn cap can stop the lookups.
      planner: () => [
        {
          spec: { name: 'recallFromMemory', readOnly: true },
          domain: `topic-${++asked}`,
          queryHint: 'topic',
          args: { topic: `topic ${asked}` },
        },
      ],
    });
    const words = ['so', 'tell', 'me', 'about', 'the', 'garden', 'and', 'the', 'move', 'again'];
    for (let n = 3; n <= words.length; n++) {
      thinker.onPartialTranscript(words.slice(0, n).join(' '), 1);
      // eslint-disable-next-line no-await-in-loop -- beats run one after another, as on a call
      await thinker.tick();
      // eslint-disable-next-line no-await-in-loop -- each beat's lookups finish before the next
      await thinker.settleInFlight();
    }
    expect(executor).toHaveBeenCalledTimes(4);

    thinker.onPartialTranscript('and one more thing', 2); // a new turn starts a new count
    await thinker.tick();
    await thinker.settleInFlight();
    expect(executor).toHaveBeenCalledTimes(5);
    thinker.dispose();
  });
});

describe('think-ahead executor', () => {
  const tools = () => ({
    getCalendarToday: {
      execute: vi.fn(
        async (_args: unknown, opts: { ctx: { userData: { userId: string } } }) =>
          `events for ${opts.ctx.userData.userId}`
      ),
    },
  });

  it("runs the call's own loaded tool with the call's user data", async () => {
    const session = { userData: { userId: 'ephemeral:fixture' } };
    const loaded = tools();
    const run = callToolsExecutor(session, () => loaded);
    const out = await run(
      { toolName: 'getCalendarToday', domain: 'd', turnNumber: 1, queryHint: '', args: {} },
      new AbortController().signal
    );
    expect(out?.summary).toBe('events for ephemeral:fixture');
    const missing = await run(
      {
        toolName: 'getContactInfo',
        domain: 'd',
        turnNumber: 1,
        queryHint: '',
        args: { name: 'Dana' },
      },
      new AbortController().signal
    );
    expect(missing).toBeNull(); // not loaded on this call: no account linked
  });

  it('runs nothing while a crisis verdict is pending or after one is decided', async () => {
    const request = {
      toolName: 'getCalendarToday',
      domain: 'd',
      turnNumber: 1,
      queryHint: '',
      args: {},
    };
    const pending = { userData: { userId: 'u-fixture' } };
    const loadedA = tools();
    noteCrisisVerdictPending(pending, new Promise(() => {}));
    expect(
      await callToolsExecutor(pending, () => loadedA)(request, new AbortController().signal)
    ).toBeNull();
    expect(loadedA.getCalendarToday.execute).not.toHaveBeenCalled();

    const decided = { userData: { userId: 'u-fixture' } };
    const loadedB = tools();
    signalCrisisDecision(decided, 'redirect');
    expect(
      await callToolsExecutor(decided, () => loadedB)(request, new AbortController().signal)
    ).toBeNull();
    expect(loadedB.getCalendarToday.execute).not.toHaveBeenCalled();
  });
});

describe('think-ahead turn boundary', () => {
  it('keeps thinking across STT finals and ends the turn when the caller turn is committed', async () => {
    vi.useFakeTimers();
    const session = new EventEmitter();
    const executor = vi.fn(async () => ({ summary: 'ok', confidence: 1, provenanceRef: 'x' }));
    const cleanups: Array<() => void> = [];
    const dual = installDualProcessCognition({
      session,
      sessionId: 'sess-boundary',
      cleanupFunctions: cleanups,
      env: { HEARTBEAT_SPECULATIVE_THINKER: 'on' },
      executor,
    });
    expect(dual).not.toBeNull();
    dual?.onTranscript('so what is on my', true); // an STT final mid-sentence
    dual?.onTranscript('calendar today', false);
    await vi.advanceTimersByTimeAsync(700);
    expect(executor).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'getCalendarToday', args: {} }),
      expect.anything()
    );
    expect(dual?.getCurrentTurnIntelligence()).toBeNull(); // the first final did not end the turn

    session.emit('conversation_item_added', {
      item: { role: 'user', textContent: 'so what is on my calendar today' },
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(dual?.getCurrentTurnIntelligence()?.validation.validated.length).toBe(1);
    for (const c of cleanups) c();
  });
});
