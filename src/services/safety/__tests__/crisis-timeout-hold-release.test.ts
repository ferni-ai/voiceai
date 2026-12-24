/**
 * CRISIS_TIMEOUT_HOLD_RELEASE: a call's memory hold whose only source was a classifier read with
 * no verdict lifts after three later caller turns read a clean none, at the next turn's read; a
 * real read at any point holds the call for good. A timed-out read is asked once more first. The
 * lift frees the memory hold only: call risk (988, transfer) and the after-call tasks stay held.
 * Flag off: main's behaviour. Every line here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crisisHeldThisCall,
  crisisMemoryHeld,
  markCrisisConfirmed,
  postCallCrisisHeld,
  readsSettledClean,
} from '../../../utils/crisis-memory-hold.js';
import {
  crisisRiskThisCall,
  noteCrisisRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../crisis-call-risk.js';
import { classifyCrisis, type CrisisGenerateFn, type CrisisVerdict } from '../crisis-classifier.js';
import { readRetryingTimeout } from '../crisis-classifier-retry.js';
import { IN_DANGER_NOW, TALK_TO_988 } from '../crisis-guard-replies.js';
import { memoryHeld, writeHeld } from '../../../utils/minor-care.js';
import {
  clearAllSTMBuffers,
  getRecentTurns,
  recordTurn,
} from '../../../memory/dynamic/stm-buffer.js';
import type { FastCaptureResult } from '../../../memory/dynamic/fast-capture.js';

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

  it('the lift frees in-call memory: a later turn reaches the short-term buffer', async () => {
    const call = newCall();
    await turns(call, [null]);
    recordTurn(call, USER, CAPTURE, LINES[1], 2);
    expect(getRecentTurns(call)).toHaveLength(0); // held: nothing kept
    await turns(call, [NONE, NONE, NONE, NONE], 1);
    recordTurn(call, USER, CAPTURE, LINES[5], 6);
    expect(getRecentTurns(call)).toHaveLength(1);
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

describe('retry once on a timeout', () => {
  const INPUT = { latest: LINES[0], earlier: [] };
  const WAIT_MS = 20;
  const NONE_REPLY = '{"risk":"none","subject":"self"}';
  /** A model that never answers until its signal aborts, `misses` times, then says none. */
  const model = (misses: number) => {
    const calls: number[] = [];
    const generate: CrisisGenerateFn = (_s, _u, signal) => {
      calls.push(Date.now());
      if (calls.length > misses) return Promise.resolve(NONE_REPLY);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    return { generate, calls };
  };
  const classify = (generate: CrisisGenerateFn) =>
    readRetryingTimeout((g) => classifyCrisis(INPUT, g, WAIT_MS), generate);

  it('(d) a timeout, then the retry says none: no hold at all', async () => {
    const { generate, calls } = model(1);
    const call = newCall();
    await read(call, LINES[0], await classify(generate));
    expect(calls).toHaveLength(2);
    expect(crisisMemoryHeld(call)).toBe(false);
  });

  it('(e) a timeout twice: held (provisional)', async () => {
    const { generate, calls } = model(2);
    const call = newCall();
    const verdict = await classify(generate);
    expect(verdict).toBeNull();
    expect(calls).toHaveLength(2); // once more only
    await read(call, LINES[0], verdict);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('each try has the same budget', async () => {
    const { generate, calls } = model(2);
    const started = Date.now();
    await classify(generate);
    expect(calls[1] - calls[0]).toBeGreaterThanOrEqual(WAIT_MS - 2);
    expect(Date.now() - started).toBeLessThan(WAIT_MS * 2 + 200);
  });

  it('an error or an unusable reply is not retried', async () => {
    const failing = vi.fn<CrisisGenerateFn>(() => Promise.reject(new Error('invented')));
    expect(await classify(failing)).toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);
    const garbled = vi.fn<CrisisGenerateFn>(() => Promise.resolve('not json'));
    expect(await classify(garbled)).toBeNull();
    expect(garbled).toHaveBeenCalledTimes(1);
  });

  it('flag off: one try, as on main', async () => {
    delete process.env[FLAG];
    const { generate, calls } = model(1);
    expect(await classify(generate)).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
