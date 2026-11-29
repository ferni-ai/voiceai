/**
 * CRISIS_HOLD_FOLLOWS_REPLY: turnHold (crisis-turn-memory.ts) reads the call's shared crisis
 * hold (utils/crisis-memory-hold.ts) once per turn. With the reply gate live it waits for the
 * gate's own read of THIS caller turn (noteReplyGateTurn, under the pusher's name for the turn,
 * callerTurnNoter) and its escalation; neither the pipeline's read nor an earlier turn's read
 * stands in for it, however its words overlap. Flag off: the pipeline's read alone, as on main.
 * Every line is fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCrisisCallRisk, trackCrisisRead } from '../../../services/safety/crisis-call-risk.js';
import {
  CRISIS_READ_WAIT,
  holdForCrisis,
  callerTurnNoter,
  noteCrisisTurnRead,
  noteReplyGateTurn,
  replyGateTurnSettled,
} from '../../../utils/crisis-memory-hold.js';
import type { CrisisDetection } from '../../processors/types.js';
import { turnHold } from '../crisis-turn-memory.js';

// A spy over the real check: one row makes it throw (the rejection branch of replyReadHold).
vi.mock('../../../utils/crisis-memory-hold.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/crisis-memory-hold.js')>();
  return { ...real, replyGateTurnSettled: vi.fn(real.replyGateTurnSettled) };
});

const WORDS = 'the garden had a slow week and the tomatoes are late again';
const ON = { CRISIS_HOLD_FOLLOWS_REPLY: 'on' }; // the reply gate is live by default
const GATE_SHADOW = { ...ON, CRISIS_GUARD_MODE: 'shadow' };
const WAIT = { ...CRISIS_READ_WAIT };
/** The turn pipeline read the turn clean. */
const CLEAN = { shouldOverrideLLM: false, isCrisis: false } as CrisisDetection;
let n = 0;
/** The pusher names the caller turn now being spoken (caller-turn-builder.ts). */
const nameTurn = (sessionId: string, callerTurn: string, words?: string): void =>
  callerTurnNoter(sessionId, ON)?.(callerTurn, words);
/** The call, and the turn being asked about: the pusher names it `${sessionId}:now`. */
const call = (): string => {
  const sessionId = `reply-hold-unit-${++n}`;
  nameTurn(sessionId, `${sessionId}:now`);
  return sessionId;
};
/** The handler's context for this call's turn (turn-handler.ts), named as the pusher named it. */
const turnOf = (sessionId: string | undefined, words = WORDS) => ({
  services: { sessionId },
  userText: words,
  userData: { callerTurnKey: `${sessionId}:now` },
});
/** The flag-on hold for this call's turn, its pipeline read clean. */
const holdOf = (
  sessionId: string | undefined,
  env: Record<string, string> = ON,
  words = WORDS
): (() => Promise<boolean>) => {
  const hold = turnHold(CLEAN, turnOf(sessionId, words), env);
  if (!hold.waits) throw new Error('flag on gave a hold that does not wait');
  return hold;
};
const ask = (sessionId: string | undefined, env?: Record<string, string>): Promise<boolean> =>
  holdOf(sessionId, env)();
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The gate's read of the turn: its classifier read (tracked) and the escalation over it. */
function gateRead(sessionId: string, verdict: Promise<{ risk: string }>, words = WORDS): void {
  trackCrisisRead(sessionId, words, verdict);
  noteReplyGateTurn(sessionId, words, { escalation: verdict }, ON);
}

beforeEach(() => {
  resetCrisisCallRisk();
  Object.assign(CRISIS_READ_WAIT, { startMs: 300, settleMs: 300 });
});
afterEach(() => void Object.assign(CRISIS_READ_WAIT, WAIT));

/**
 * The lane-28 shapes (#4090): an EARLIER caller turn of the call was read clean by the gate,
 * then this turn's gate read lands only after the writers ask (and finds a crisis). On the old
 * head the earlier read's words matched this turn's by substring, so it stood in for this turn's
 * read and every writer kept the turn. Now only this turn's own read counts: held.
 */
describe('turnHold: an earlier turn never stands in for this turn', () => {
  const NOW = "no i don't know, it took a while, thank you lol honestly nothing feels worth it";
  const fillers = (k: number) => Array.from({ length: k }, (_, i) => `the bus ran late again ${i}`);
  it.each([
    ['no', ['no']],
    ['ok inside took', ['ok']],
    ["i don't know", ["i don't know"]],
    ['thank you', ['thank you']],
    ['earlier contains now', [`${NOW} and the cat agrees`]],
    ['now contains earlier', ['honestly']],
    ['an exact repeat', [NOW]],
    ["'no' 15 turns back", ['no', ...fillers(14)]],
    ["'no' 16 turns back", ['no', ...fillers(15)]],
    ['an unrelated earlier turn (control)', ['the garden is fine']],
  ])('%s: held until this turn is read, then held by its crisis', async (_shape, earlier) => {
    const sessionId = `reply-hold-unit-${++n}`;
    earlier.forEach((said, i) => {
      nameTurn(sessionId, `${sessionId}:${i}`);
      gateRead(sessionId, Promise.resolve({ risk: 'none' }), said);
    });
    await sleep(0);
    nameTurn(sessionId, `${sessionId}:now`);
    const held = holdOf(sessionId, ON, NOW)(); // a writer asks before the gate reads this turn
    await sleep(150);
    let finish: () => void = () => undefined;
    const escalation = new Promise<void>((resolve) => {
      finish = resolve;
    });
    noteReplyGateTurn(sessionId, NOW, { escalation }, ON);
    setTimeout(() => {
      holdForCrisis(sessionId); // this turn's own gate read found a crisis, two polls later
      finish();
    }, 250);
    expect(await held).toBe(true);
  });

  it("a fragment of this same turn (a preflight read) does not stand in for the turn's words", async () => {
    const sessionId = call();
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), 'the garden had a slow week');
    const held = ask(sessionId);
    await sleep(150);
    gateRead(
      sessionId,
      Promise.resolve({ risk: 'crisis' }).then((v) => {
        holdForCrisis(sessionId);
        return v;
      })
    );
    expect(await held).toBe(true);
  });

  it('this turn read clean after an overlapping earlier turn: not held (the hold still lets turns record)', async () => {
    const sessionId = `reply-hold-unit-${++n}`;
    nameTurn(sessionId, `${sessionId}:0`);
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), 'no');
    nameTurn(sessionId, `${sessionId}:now`);
    const kept = ask(sessionId);
    await sleep(150);
    gateRead(sessionId, Promise.resolve({ risk: 'none' }));
    expect(await kept).toBe(false);
  });
});

/**
 * The lane-28 shapes on #4090's second head: the caller's NEXT turn opens before the previous
 * reply's gate notes its read (an interim at reply start, a barge-in, a tool follow-up), so the
 * turn open at note time is not the turn the gate read. The read is filed under the one turn that
 * has the words it read; two candidates (an exact repeat, or a new turn that has not spoken yet)
 * name no turn, and a turn with no read of its own is held (fail closed).
 */
describe('turnHold: a gate read is filed under the turn that has its words', () => {
  /** The handler's hold for one named turn of the call. */
  const holdFor = (sessionId: string, key: string, words: string) =>
    turnHold(
      CLEAN,
      { services: { sessionId }, userText: words, userData: { callerTurnKey: key } },
      ON
    );
  /** A gate read that finds a crisis `ms` from now and holds the call. */
  const crisisAfter = (sessionId: string, ms: number): Promise<{ risk: string }> =>
    sleep(ms).then(() => {
      holdForCrisis(sessionId);
      return { risk: 'crisis' };
    });
  /** The turn's own gate read finds a crisis, 250 ms after the writers asked. */
  const crisisLater = (sessionId: string, words: string): void => {
    setTimeout(() => gateRead(sessionId, crisisAfter(sessionId, 0), words), 250);
  };

  it.each(['yeah', 'no'])(
    "turn 2 opens at an interim before turn 1's read is noted, then says %s again: held",
    async (said) => {
      const sessionId = `reply-hold-unit-${++n}`;
      nameTurn(sessionId, `${sessionId}:1`, said);
      nameTurn(sessionId, `${sessionId}:2`, said); // turn 2 already has its final
      const turn2 = holdFor(sessionId, `${sessionId}:2`, said)();
      await sleep(50);
      gateRead(sessionId, Promise.resolve({ risk: 'none' }), said); // turn 1's, noted late
      crisisLater(sessionId, said); // turn 2's own read finds a crisis
      expect(await turn2).toBe(true);
    }
  );

  it("turn 2 has only an interim when turn 1's read is noted late: neither turn is credited", async () => {
    const sessionId = `reply-hold-unit-${++n}`;
    nameTurn(sessionId, `${sessionId}:1`, WORDS);
    nameTurn(sessionId, `${sessionId}:2`); // an interim opened turn 2, no final yet
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), WORDS);
    expect(await holdFor(sessionId, `${sessionId}:2`, WORDS)()).toBe(true);
    expect(await holdFor(sessionId, `${sessionId}:1`, WORDS)()).toBe(true);
  });

  it('a tool follow-up re-gate of turn 1 during turn 2: turn 1 keeps its read, turn 2 waits for its own', async () => {
    const sessionId = `reply-hold-unit-${++n}`;
    const two = 'the garden is fine today';
    nameTurn(sessionId, `${sessionId}:1`, WORDS);
    nameTurn(sessionId, `${sessionId}:2`, two);
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), WORDS); // the re-gate of turn 1
    expect(await holdFor(sessionId, `${sessionId}:1`, WORDS)()).toBe(false);
    const turn2 = holdFor(sessionId, `${sessionId}:2`, two)(); // asked before its own read
    await sleep(50);
    gateRead(sessionId, crisisAfter(sessionId, 100), two); // turn 2's own read, a crisis
    expect(await turn2).toBe(true);
  });

  it("each turn's own read is filed under it when the words differ: neither is held", async () => {
    const sessionId = `reply-hold-unit-${++n}`;
    const two = 'the garden is fine today';
    nameTurn(sessionId, `${sessionId}:1`, WORDS);
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), WORDS);
    nameTurn(sessionId, `${sessionId}:2`, two);
    gateRead(sessionId, Promise.resolve({ risk: 'none' }), two);
    expect(await holdFor(sessionId, `${sessionId}:1`, WORDS)()).toBe(false);
    expect(await holdFor(sessionId, `${sessionId}:2`, two)()).toBe(false);
  });
});

describe('turnHold', () => {
  it("the check of the gate's read throws: held (fail closed), and the handler's hold does not", async () => {
    const sessionId = call();
    gateRead(sessionId, Promise.resolve({ risk: 'none' })); // read clean: kept unless it throws
    expect(await ask(sessionId)).toBe(false);
    vi.mocked(replyGateTurnSettled).mockRejectedValueOnce(new Error('the check failed'));
    expect(await ask(sessionId)).toBe(true);
  });

  it("flag off (unset or off): the pipeline's read alone, and the gate notes nothing", async () => {
    for (const env of [{}, { CRISIS_HOLD_FOLLOWS_REPLY: 'off' }]) {
      const clean = turnHold(CLEAN, turnOf(call()), env);
      expect([clean.waits, clean.read, await clean()]).toEqual([false, false, false]);
      expect(await turnHold({ ...CLEAN, isCrisis: true }, turnOf(call()), env)()).toBe(true);
    }
    const sessionId = call();
    noteReplyGateTurn(sessionId, WORDS, { escalation: null }, {});
    expect(await ask(sessionId)).toBe(true); // no gate read of the turn was noted
  });

  it('the pipeline and the gate both read the turn clean: not held', async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS); // the pipeline's pattern read (turn-crisis.ts)
    gateRead(sessionId, Promise.resolve({ risk: 'none' }));
    expect(await ask(sessionId)).toBe(false);
  });

  it("the gate's classifier read finds a crisis after the pipeline read passed: held", async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS);
    let finish: (v: { risk: string }) => void = () => undefined;
    gateRead(
      sessionId,
      new Promise<{ risk: string }>((resolve) => {
        finish = resolve;
      })
    );
    const held = ask(sessionId);
    setTimeout(() => finish({ risk: 'crisis' }), 20);
    expect(await held).toBe(true);
  });

  it('the gate registers its read only after the pipeline read settled clean: held', async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS);
    const held = ask(sessionId); // a writer asks before the gate has read the turn
    await sleep(120);
    gateRead(sessionId, Promise.resolve({ risk: 'crisis' }));
    expect(await held).toBe(true);
  });

  it("waits for the gate's escalation itself, as when its classifier read starts later: held", async () => {
    const sessionId = call();
    let finish: () => void = () => undefined;
    const escalation = new Promise<void>((resolve) => {
      finish = resolve;
    });
    noteReplyGateTurn(sessionId, WORDS, { escalation }, ON);
    const held = ask(sessionId);
    setTimeout(() => {
      holdForCrisis(sessionId); // the gate's deferred read found risk on the call
      finish();
    }, 50);
    expect(await held).toBe(true);
  });

  it("the pipeline's read alone, no gate read within the wait: held (fail closed)", async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS);
    expect(await ask(sessionId)).toBe(true);
  });

  it("the gate's read fails: held (fail closed)", async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS);
    gateRead(sessionId, Promise.reject(new Error('classifier unavailable')));
    expect(await ask(sessionId)).toBe(true);
  });

  it("the gate's read is still pending past the wait: held (fail closed)", async () => {
    const sessionId = call();
    gateRead(
      sessionId,
      new Promise<{ risk: string }>(() => {
        // never settles
      })
    );
    expect(await ask(sessionId)).toBe(true);
  });

  it('no read of the turn ever started, or no session: held (fail closed)', async () => {
    expect(await ask(call())).toBe(true);
    expect(await ask(undefined)).toBe(true);
  });

  it('the pusher named no turn: the gate read counts for none, and a turn with no name is held', async () => {
    const unnamed = `reply-hold-unit-${++n}`; // no turn was ever named for this call
    gateRead(unnamed, Promise.resolve({ risk: 'none' }));
    expect(await ask(unnamed)).toBe(true);
    const unnamedTurn = { services: { sessionId: unnamed }, userText: WORDS, userData: {} };
    expect(await turnHold(CLEAN, unnamedTurn, ON)()).toBe(true); // no name on either side
    const sessionId = call();
    gateRead(sessionId, Promise.resolve({ risk: 'none' }));
    const nameless = { services: { sessionId }, userText: WORDS, userData: {} };
    expect(await turnHold(CLEAN, nameless, ON)()).toBe(true);
    expect(await ask(sessionId)).toBe(false); // the same read, asked by its own named turn
  });

  it("with the gate in shadow (no gate read), the pipeline's clean read counts, as today", async () => {
    const sessionId = call();
    noteCrisisTurnRead(sessionId, WORDS);
    expect(await ask(sessionId, GATE_SHADOW)).toBe(false);
  });

  it('asks the shared hold once per turn: a later writer of the turn gets the same answer', async () => {
    const sessionId = call();
    gateRead(sessionId, Promise.resolve({ risk: 'none' }));
    const hold = holdOf(sessionId);
    expect(await hold()).toBe(false);
    holdForCrisis(sessionId); // a later call-level hold is the next turn's to read
    expect(await hold()).toBe(false);
    expect(await ask(sessionId)).toBe(true);
  });
});
