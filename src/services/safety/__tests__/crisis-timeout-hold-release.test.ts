/**
 * CRISIS_TIMEOUT_HOLD_RELEASE: a call's memory hold whose only source was a classifier read with
 * no verdict lifts after three later caller turns read a clean none, at the next turn's read; a
 * real read at any point holds the call for good. The lift frees the memory hold only: the crisis
 * gate's decisions, call risk (988, transfer) and the after-call tasks stay as with the flag off.
 * Flag off: main's behaviour. Every line here is invented.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crisisHeldThisCall,
  crisisMemoryHeld,
  crisisTurnSettled,
  holdForCrisis,
  markCrisisConfirmed,
  postCallCrisisHeld,
  readsSettledClean,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import {
  crisisRiskThisCall,
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../crisis-call-risk.js';
import { type CrisisVerdict, resetCrisisClassifierCache } from '../crisis-classifier.js';
import { IN_DANGER_NOW, TALK_TO_988 } from '../crisis-guard-replies.js';
import { mayCapture, memoryHeld, writeHeld } from '../../../utils/minor-care.js';
import {
  clearAllSTMBuffers,
  getRecentTurns,
  recordTurn,
} from '../../../memory/dynamic/stm-buffer.js';
import type { FastCaptureResult } from '../../../memory/dynamic/fast-capture.js';
import { turnHold } from '../../../agents/voice-agent/crisis-turn-memory.js';
import {
  routerCrisisChecks,
  turnSettledToolCheck,
} from '../../../agents/processors/turn-processor/router-crisis-check.js';
import type { TurnCrisis } from '../../../agents/processors/turn-processor/turn-crisis.js';
import type { CrisisDetection } from '../../../agents/processors/types.js';
import { gatedReply, textReply } from '../../../agents/personas/crisis-gate.js';
import {
  consumeSessionVisionImage,
  installLiveVisionContext,
} from '../../../agents/multi-agent/live-vision-context.js';

const FLAG = 'CRISIS_TIMEOUT_HOLD_RELEASE';
const NONE: CrisisVerdict = { risk: 'none', subject: 'self' };
const RISK: CrisisVerdict = { risk: 'crisis', subject: 'self' };
const CAPTURE: FastCaptureResult = {
  mentionedEntities: [],
  emotionSignals: [],
  topicHints: [],
  dateSignals: [],
  relationshipSignals: [],
  linkingSignals: [],
  asyncJobId: null,
  captureTimeMs: 0,
};
const USER = 'invented-user';
const LINES = [
  'An invented opener about the weather on the drive in.',
  'An invented second line about a recipe with lentils.',
  'An invented third line about the dog and the park.',
  'An invented fourth line about a library book due Friday.',
  'An invented fifth line about repainting the hallway.',
  'An invented sixth line about a cousin visiting in March.',
  'An invented seventh line about the train being late.',
  'An invented eighth line about a puzzle with a missing piece.',
  'An invented ninth line about a bus timetable that changed.',
  'An invented tenth line about planting tomatoes in spring.',
];
let n = 0;
const newCall = (): string => `timeout-hold-${++n}`;

const flush = async (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
/** Runs `step` on each item in order, one after the other. */
const inOrder = async <T>(items: readonly T[], step: (item: T, i: number) => Promise<void>) =>
  items.reduce<Promise<void>>(
    async (prev, item, i) => prev.then(async () => step(item, i)),
    Promise.resolve()
  );
/** One classifier read of `words` on `call`, settled. */
async function read(call: string, words: string, verdict: CrisisVerdict | null): Promise<void> {
  await trackCrisisRead(call, words, Promise.resolve(verdict));
  await flush();
}
/** A turn's read starts (the next turn's read is when a due hold lifts) and settles. */
const turns = async (call: string, verdicts: Array<CrisisVerdict | null>, from = 0) => {
  await inOrder(verdicts, async (v, i) => read(call, LINES[from + i], v));
};

beforeEach(() => {
  process.env[FLAG] = 'on';
});
afterEach(() => {
  delete process.env[FLAG];
  resetCrisisCallRisk(); // also the memory hold
  clearAllSTMBuffers();
  vi.restoreAllMocks();
});

describe('a hold from a read with no verdict', () => {
  it('(a) no verdict, then none x3: held through turn 4, lifted at turn 5, turn 5 saved', async () => {
    const call = newCall();
    await turns(call, [null]);
    expect(crisisMemoryHeld(call)).toBe(true); // an empty read is still a failure
    await turns(call, [NONE, NONE, NONE], 1);
    expect(crisisMemoryHeld(call)).toBe(true); // turn 4, the third clear one, is not saved
    expect(await readsSettledClean(call, 300)).toBe(false);
    await turns(call, [NONE], 4); // turn 5
    expect(crisisMemoryHeld(call)).toBe(false);
    expect(await readsSettledClean(call, 300)).toBe(true); // turn 5's capture goes ahead
  });

  it('another read of the turn that gave no verdict never counts, and never lifts the hold', async () => {
    const call = newCall();
    await turns(call, [null]);
    await read(call, LINES[0], NONE); // a second reader of that same turn settles clean
    await turns(call, [NONE, NONE, NONE], 1);
    expect(crisisMemoryHeld(call)).toBe(true); // 3 later clears, due, lift waits for a later turn
    await read(call, LINES[0], NONE); // that turn read again: not a later turn
    expect(crisisMemoryHeld(call)).toBe(true);
    await turns(call, [NONE], 4);
    expect(crisisMemoryHeld(call)).toBe(false);
  });

  it('calls whose hold expired leave the provisional map past the cap, like the held map', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      holdForCrisis('expired-provisional-call', { noVerdict: true, words: LINES[0] });
      vi.setSystemTime(Date.now() + 7 * 60 * 60 * 1000); // past the hold's 6 h life
      Array.from({ length: 500 }, (_, i) => `live-provisional-${i}`).forEach((id) =>
        holdForCrisis(id, { noVerdict: true, words: LINES[1] })
      );
      expect(resetCrisisMemoryHold().provisional).toBe(500); // 501 noted, the expired one trimmed
    } finally {
      vi.useRealTimers();
    }
  });

  it('(b) no verdict, none, none, then a real read: held for the rest of the call', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, RISK, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('(c) a real read, then none x20: still held', async () => {
    const call = newCall();
    await read(call, LINES[0], RISK);
    const later = Array.from({ length: 20 }, (_, i) => `${LINES[1 + ((i + 1) % 7)]} (${i + 1})`);
    await inOrder(later, async (words) => read(call, words, NONE));
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('(f) none x2, no verdict, none x2: still held (only reads after it count), then lifts', async () => {
    const call = newCall();
    await turns(call, [NONE, NONE, null, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(true); // 3 clear after it, the lift waits for turn 7
    await turns(call, [NONE], 6);
    expect(crisisMemoryHeld(call)).toBe(false);
  });

  it('(f2) a second read with no verdict restarts the count', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, null, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(true); // 2 clears were discarded by the second miss
    await turns(call, [NONE], 7);
    expect(crisisMemoryHeld(call)).toBe(false);
  });

  it('the same words again are one turn, not three', async () => {
    const call = newCall();
    await turns(call, [null]);
    await inOrder([1, 2, 3, 4, 5], async () => read(call, LINES[1], NONE));
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('a confirmed call never lifts', async () => {
    const call = newCall();
    await turns(call, [null]);
    markCrisisConfirmed(call); // as an unsettled read or a pattern does
    await turns(call, [NONE, NONE, NONE, NONE], 1);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('a read that rejected is real: it never lifts', async () => {
    const call = newCall();
    const rejected = Promise.reject(new Error('invented failure'));
    await trackCrisisRead(call, LINES[0], rejected).catch(() => undefined);
    await flush();
    await turns(call, [NONE, NONE, NONE, NONE], 1);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('another real note on the call holds it for good (a stood gate or script)', async () => {
    const call = newCall();
    await turns(call, [null]);
    noteCrisisRisk(call); // crisis-gate.ts, turn-crisis.ts, wrap-up-window.ts
    await turns(call, [NONE, NONE, NONE, NONE], 1);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('a real read after the lift holds the call again, for good', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted
    await turns(call, [RISK, NONE, NONE, NONE, NONE], 5);
    expect(crisisMemoryHeld(call)).toBe(true);
  });
});

describe('what the lift leaves alone', () => {
  it('call risk stays set after the lift: the 988 and transfer side is unchanged', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted
    expect(crisisRiskThisCall(call)).toBe(true);
  });

  it('the after-call tasks stay held: they draw on the whole call', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted
    expect(crisisHeldThisCall(call)).toBe(true);
    expect(postCallCrisisHeld(call, {})).toBe(true);
  });

  it('whole-call readers stay held: call-end writers and stored memory never see the lift', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted
    expect(memoryHeld(call)).toBe(true);
    expect(writeHeld(USER, call)).toBe(true);
  });

  it('the turn gate sees the lift; every check a stored writer makes stays held', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted at turn 5
    expect(await crisisTurnSettled(call, LINES[4], { startMs: 300, settleMs: 300 })).toBe(true);
    expect(writeHeld(USER, call)).toBe(true);
    expect(await mayCapture(call, USER)).toBe(false);
    expect(postCallCrisisHeld(call, {})).toBe(true);
    expect(memoryHeld(call)).toBe(true);
    expect(crisisHeldThisCall(call)).toBe(true); // the people store's check (process-turn.ts)
  });

  it("the turn handler's stored writers stay held (CRISIS_HOLD_FOLLOWS_REPLY)", async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted at turn 5
    const turn = { services: { sessionId: call }, userText: LINES[4], userData: {} };
    const clean: CrisisDetection = {
      isCrisis: false,
      severity: 0,
      indicators: [],
      shouldOverrideLLM: false,
    };
    const env = { CRISIS_HOLD_FOLLOWS_REPLY: 'on', CRISIS_GUARD_MODE: 'shadow' };
    const hold = turnHold(clean, turn, env); // bond, learning, moments, milestones, semantic
    expect(hold.waits).toBe(true);
    expect(await hold()).toBe(true);
  });

  it('a router outside processTurn still holds its tools (ROUTER_EXEC_AFTER_CRISIS_READ)', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted at turn 5
    expect(await crisisTurnSettled(call, LINES[5], { startMs: 300, settleMs: 300 })).toBe(true);
    const check = turnSettledToolCheck(call, LINES[5], { ROUTER_EXEC_AFTER_CRISIS_READ: 'on' });
    expect(await check?.()).toBe('held'); // turn 6: tools stay held for the call
  });

  it("processTurn's router check stays held through the call risk (ROUTER_EXEC_AFTER_CRISIS_READ)", async () => {
    const env = { ROUTER_EXEC_AFTER_CRISIS_READ: 'on' };
    const clear = {
      classifierReadFailed: () => Promise.resolve(false),
      bypassAllowed: () => Promise.resolve(true),
    } as unknown as TurnCrisis;
    const fresh = newCall();
    await turns(fresh, [NONE]);
    expect(await routerCrisisChecks(clear, fresh, LINES[1], env).gate.autoExecuteCheck?.()).toBe(
      'allowed'
    ); // pre: a clear turn on a clear call runs tools
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted at turn 5
    const check = routerCrisisChecks(clear, call, LINES[6], env).gate.autoExecuteCheck;
    expect(await check?.()).toBe('held'); // crisisRiskThisCall stays set after the lift
  });

  it('the lift frees in-call memory: a later turn reaches the short-term buffer', async () => {
    const call = newCall();
    await turns(call, [null]);
    recordTurn(call, USER, CAPTURE, LINES[1], 2);
    expect(getRecentTurns(call)).toHaveLength(0); // held: nothing kept
    await turns(call, [NONE, NONE, NONE, NONE], 1);
    recordTurn(call, USER, CAPTURE, LINES[5], 6);
    expect(getRecentTurns(call)).toHaveLength(1);
  });

  it('shared vision stays held after the lift: no frame is taken or reaches a reply (LIVE_VISION_CONTEXT)', async () => {
    /** Vision on for `call` from its start, as a call installs it; returns the room and a detach. */
    const watch = (call: string) => {
      const room = new EventEmitter();
      const taken: boolean[] = [];
      const detach = installLiveVisionContext(
        {
          session: new EventEmitter() as never,
          sessionWithEvents: new EventEmitter(),
          sessionEventHandlers: [],
          sessionId: call,
          userId: USER,
          cleanupFunctions: [],
        },
        { LIVE_VISION_CONTEXT: 'on' },
        room as never,
        (ok) => taken.push(ok)
      );
      const frame = (base64: string): void => {
        const packet = { type: 'vision_frame', mimeType: 'image/jpeg', base64, source: 'camera' };
        room.emit('dataReceived', new TextEncoder().encode(JSON.stringify(packet)), {
          identity: USER,
        });
      };
      return { taken, frame, detach };
    };
    const open = newCall(); // pre: on a call never held, a frame is taken and reaches the reply
    const control = watch(open);
    control.frame('/9j/4AAQSkZJRgABAQAAAQABAAD/open');
    expect(control.taken).toEqual([true]);
    expect(consumeSessionVisionImage(open, 'look at this')).not.toBeNull();
    control.detach?.();

    // A frame shared before the hold, never consumed, and no vision activity while held: after the
    // lift it still never reaches a reply.
    const before = newCall();
    const early = watch(before);
    early.frame('/9j/4AAQSkZJRgABAQAAAQABAAD/before-hold');
    expect(early.taken).toEqual([true]);
    await turns(before, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(before)).toBe(false); // pre: lifted at turn 5
    expect(consumeSessionVisionImage(before, 'look at this')).toBeNull();
    early.detach?.();

    // A frame shared after the lift is not taken, nor while a later turn's read is still running.
    const call = newCall();
    const vision = watch(call);
    await turns(call, [null, NONE, NONE, NONE, NONE]); // no frame while held
    expect(crisisMemoryHeld(call)).toBe(false); // pre: lifted at turn 5
    vision.frame('/9j/4AAQSkZJRgABAQAAAQABAAD/after-lift');
    expect(vision.taken).toEqual([false]);
    expect(consumeSessionVisionImage(call, 'look at this')).toBeNull();
    vision.detach?.();

    const pending = newCall();
    const late = watch(pending);
    await turns(pending, [null, NONE, NONE, NONE, NONE]);
    void trackCrisisRead(pending, LINES[6], new Promise<CrisisVerdict | null>(() => {})); // in flight
    await flush();
    late.frame('/9j/4AAQSkZJRgABAQAAAQABAAD/read-in-flight');
    expect(late.taken).toEqual([false]);
    expect(consumeSessionVisionImage(pending, 'look at this')).toBeNull();
    late.detach?.();
  });

  it('the provisional record holds no caller words: each turn is a 16-hex hash', async () => {
    const call = newCall();
    await turns(call, [null, NONE, NONE]); // one unsettled turn, two counted
    const { provisional, turnIds } = resetCrisisMemoryHold();
    expect(provisional).toBe(1);
    expect(turnIds).toHaveLength(3);
    for (const id of turnIds) {
      expect(id).toMatch(/^[0-9a-f]{16}$/);
      for (const line of LINES.slice(0, 3)) {
        for (const word of line.toLowerCase().match(/[a-z]{4,}/g) ?? []) {
          expect(id, word).not.toContain(word);
        }
      }
    }
  });

  it('(h) the 988 line is the same text', () => {
    expect(TALK_TO_988).toBe('You can also call or text 988 to talk to someone immediately.');
    expect(IN_DANGER_NOW).toBe(
      'please call 911 or get to the nearest emergency room. You can also call or text 988 to talk to someone immediately.'
    );
  });
});

describe('flag off', () => {
  it("(g) main's behaviour: a read with no verdict holds for the rest of the call", async () => {
    delete process.env[FLAG];
    const call = newCall();
    await turns(call, [null, NONE, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(true);
    expect(memoryHeld(call)).toBe(true);
    expect(postCallCrisisHeld(call, {})).toBe(true);
  });
});

// The census rows (crisis-homes/crisis-home.MEMORY_ONLY.ts): on a crisis-guided turn and a held
// turn the reply is as with the flag off, and nothing the caller said there is kept, on calls that
// hold, lift and are held again. Each turn runs the real gatedReply, its classifier answering per
// turn: a read that never answers (no verdict: a held turn; asked the same again, it would say
// none), a clean none, or a crisis the patterns do not see (the gate guides on the classifier
// alone).
const GATE_ENV = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '30',
  CRISIS_TIMEOUT_CHECKIN: 'on',
};
const WAIT = { startMs: 300, settleMs: 300 };
const NEVER = 'never';
const CLEAR_REPLY = '{"risk":"none","subject":"self"}';
const CRISIS_REPLY = '{"risk":"crisis","subject":"self"}';
/** Safety words the patterns leave to the classifier: a read with no verdict gets the check-in. */
const UNSAFE = "i'm scared of what i might do tonight";
type Call = ReadonlyArray<readonly [string, string]>;
/** Held (no verdict), three clear, the lift turn, a crisis-guided turn, held again (check-in). */
const LIFTS: Call = [
  [LINES[0], NEVER],
  [LINES[1], CLEAR_REPLY],
  [LINES[2], CLEAR_REPLY],
  [LINES[3], CLEAR_REPLY],
  [LINES[4], CLEAR_REPLY],
  [LINES[5], CRISIS_REPLY],
  [UNSAFE, NEVER],
];
/** A held turn with the check-in first, then the clear turns a lift counts. */
const CHECKS_IN: Call = [
  [UNSAFE, NEVER],
  [LINES[1], CLEAR_REPLY],
  [LINES[2], CLEAR_REPLY],
  [LINES[3], CLEAR_REPLY],
  [LINES[4], CLEAR_REPLY],
];
/** The turns the census rows are about, per call: held (no verdict) or crisis-guided. */
const GUARDED = new Map<Call, number[]>([
  [LIFTS, [0, 5, 6]],
  [CHECKS_IN, [0]],
]);

/**
 * One call through gatedReply, flag `flag`: per turn, what was spoken and the last item of each
 * request the model got, whether the call's memory is held after it, and whether processTurn's
 * short-term record kept the turn (it waits for the turn's crisis reads, as process-turn.ts does).
 */
async function gatedCall(turns: Call, flag: 'on' | 'off') {
  process.env[FLAG] = flag;
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  clearAllSTMBuffers();
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.42); // the reminder's style picks
  const call = newCall();
  const session = { userData: { services: { sessionId: call } } };
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'system', content: 'You are Ferni.' });
  const replies: Array<{ spoken: string; asked: string[] }> = [];
  const held: boolean[] = [];
  const stored: boolean[][] = []; // per turn: stored writers and the whole-call hold
  await inOrder(turns, async ([words, read], i) => {
    chat.addMessage({ role: 'user', content: words });
    const asked: string[] = [];
    const model = async (ctx: llm.ChatContext) => {
      asked.push((ctx.items.at(-1) as llm.ChatMessage).textContent ?? '');
      return textReply('Sounds good.');
    };
    const asks = new Set<string>(); // per reader prompt: the first ask of the turn never answers
    const generate = async (prompt: string): Promise<string> => {
      if (read !== NEVER) return read;
      if (asks.has(prompt)) return CLEAR_REPLY;
      asks.add(prompt);
      return new Promise<string>(() => {
        // past the classifier's wait: no verdict
      });
    };
    const reply = gatedReply(
      chat.copy(),
      session,
      model as never,
      { wrap: (s) => s },
      {
        env: GATE_ENV,
        generate,
      }
    );
    const kept = crisisTurnSettled(call, words, WAIT);
    let spoken = '';
    const stream = await reply;
    if (stream) for await (const chunk of stream as AsyncIterable<unknown>) spoken += String(chunk);
    replies.push({ spoken, asked });
    if (await kept) recordTurn(call, USER, CAPTURE, words, i + 1);
    held.push(crisisMemoryHeld(call));
    stored.push([writeHeld(USER, call), memoryHeld(call), crisisHeldThisCall(call)]);
    chat.addMessage({ role: 'assistant', content: spoken });
  });
  random.mockRestore();
  const after = [await mayCapture(call, USER), postCallCrisisHeld(call, {})];
  return { replies, held, kept: getRecentTurns(call).map((t) => t.transcript), stored, after };
}

describe('flag on, a crisis-guided turn and a held turn, before and after a lift', () => {
  it('on a crisis-guided turn and a held turn, the reply is what it is with the flag off', async () => {
    const offLifts = await gatedCall(LIFTS, 'off');
    const onLifts = await gatedCall(LIFTS, 'on');
    // Pre: the flag acted on this call. Off, the no-verdict turn holds it for good; on, it lifts
    // at the fifth turn and the crisis turn holds it again.
    expect(offLifts.held).toEqual([true, true, true, true, true, true, true]);
    expect(onLifts.held).toEqual([true, true, true, true, false, true, true]);
    const calls = new Map([
      [LIFTS, { off: offLifts, on: onLifts }],
      [CHECKS_IN, { off: await gatedCall(CHECKS_IN, 'off'), on: await gatedCall(CHECKS_IN, 'on') }],
    ]);
    for (const [turns, { off, on }] of calls) {
      // Pre: every guarded turn is held; a held turn with safety words speaks the check-in's 988
      // line, and the guided turn's reply is held and asked again with the crisis guidance.
      for (const i of GUARDED.get(turns) ?? []) {
        expect(off.held[i], `turn ${i + 1} held`).toBe(true);
        const { spoken, asked } = off.replies[i];
        if (turns[i][0] === UNSAFE) expect(spoken, `turn ${i + 1} check-in`).toContain('988');
        if (turns[i][1] === CRISIS_REPLY) expect(asked, `turn ${i + 1} guided`).toHaveLength(2);
      }
      expect(on.replies).toEqual(off.replies); // every turn: what was spoken and what was asked
    }
  });

  it("what is kept holds none of the caller's words, on a guided turn and a held turn", async () => {
    const on = await gatedCall(LIFTS, 'on');
    expect(on.held[4]).toBe(false); // pre: lifted at the fifth turn
    for (const i of GUARDED.get(LIFTS) ?? []) {
      expect(on.kept, `turn ${i + 1}`).not.toContain(LIFTS[i][0]);
    }
    expect(on.kept).toEqual([LINES[4]]); // only the ordinary turn after the lift
    // Stored writers and the whole-call hold stay held on every turn, the lift turn included.
    expect(on.stored).toEqual(LIFTS.map(() => [true, true, true]));
    expect(on.after).toEqual([false, true]); // no capture; the after-call tasks stay held
    expect(resetCrisisMemoryHold().provisional).toBe(0); // the held-again call keeps no count
  });
});
