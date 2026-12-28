/**
 * #3997: a caller turn the speech-to-text split into several final segments writes once, from the
 * run with the turn's whole words (TURN_WRITES_ONCE). Every line is fictional.
 */
import { describe, expect, it, vi } from 'vitest';
import { callerTurnBuilder } from '../../multi-agent/caller-turn-builder.js';
import { turnHold, writeInBackground } from '../../voice-agent/crisis-turn-memory.js';
import type { CrisisDetection } from '../../processors/types.js';
import { keepsWrites, noteTurnWords } from '../caller-turn-writes.js';

/** caller-turn-writes.ts END_WAIT_MS: how long a turn that never ends is waited for. */
const END_WAIT_MS = 15_000;

const ON = { TURN_WRITES_ONCE: 'on' };
const CLEAN = { shouldOverrideLLM: false, isCrisis: false } as CrisisDetection;

/** One run of the turn handler for a segment: its hold, and a writer started on it. */
function runFor(text: string, key: string, env: Record<string, string>) {
  const hold = turnHold(
    CLEAN,
    { services: { sessionId: 'writes-once' }, userText: text, userData: { callerTurnKey: key } },
    env
  );
  const write = vi.fn(async (_data: { crisisTurn: boolean }) => undefined);
  writeInBackground(hold, { crisisTurn: false }, write, 'test-writer');
  return { hold, write };
}

/** Two segments of one turn, each run starting a writer, then the turn ends. */
async function splitTurn(env: Record<string, string>) {
  const turn = callerTurnBuilder(undefined, env);
  const first = turn.add('I finally called my sister');
  const early = runFor(first.text, first.key, env);
  const whole = turn.add('and we talked for an hour');
  const late = runFor(whole.text, whole.key, env);
  turn.end();
  await vi.waitFor(() => expect(late.write).toHaveBeenCalled());
  await new Promise<void>((r) => {
    setTimeout(r, 0);
  });
  return { early, late, earlyHeld: await early.hold(), lateHeld: await late.hold() };
}

describe('TURN_WRITES_ONCE on crisis turns (crisis lane: MEMORY_ONLY)', () => {
  const GUIDED = { shouldOverrideLLM: false, isCrisis: true } as CrisisDetection;
  // A guided turn, and a turn with no crisis read yet (held: fail closed)
  const CRISIS_TURNS: Array<[string, CrisisDetection | undefined]> = [
    ['guided', GUIDED],
    ['held', undefined],
  ];

  it('on a crisis-guided turn and a held turn, the turn read is the same as with the flag off', () => {
    for (const [, crisis] of CRISIS_TURNS) {
      const turn = { services: {}, userText: 'a fictional line', userData: { callerTurnKey: 'k' } };
      expect(turnHold(crisis, turn, ON).read).toBe(turnHold(crisis, turn, {}).read);
      expect(turnHold(crisis, turn, ON).read).toBe(true);
    }
  });

  it("on a crisis-guided turn and a held turn, no writer keeps the caller's words with the flag on", async () => {
    for (const [name, crisis] of CRISIS_TURNS) {
      const turn = callerTurnBuilder(undefined, ON);
      const first = turn.add(`a fictional ${name} line`);
      const whole = turn.add('and the rest of it');
      const runs = [first, whole].map(({ text, key }) => {
        const hold = turnHold(
          crisis,
          {
            services: { sessionId: 'writes-once' },
            userText: text,
            userData: { callerTurnKey: key },
          },
          ON
        );
        const write = vi.fn(async (_data: { crisisTurn: boolean }) => undefined);
        writeInBackground(hold, { crisisTurn: hold.read }, write, 'test-writer');
        return { hold, write };
      });
      turn.end();
      await vi.waitFor(() => expect(runs[1]?.write).toHaveBeenCalled());
      for (const run of runs) {
        await expect(run.hold()).resolves.toBe(true); // fast capture skips
        for (const [data] of run.write.mock.calls) expect(data.crisisTurn).toBe(true); // writers hold
      }
      expect(runs[0]?.write).not.toHaveBeenCalled();
    }
  });
});

describe('TURN_WRITES_ONCE', () => {
  it('on: only the run with the whole turn writes, and it writes once', async () => {
    const { early, late, earlyHeld, lateHeld } = await splitTurn(ON);
    expect(early.write).not.toHaveBeenCalled();
    expect(late.write).toHaveBeenCalledTimes(1);
    expect(late.write).toHaveBeenCalledWith({ crisisTurn: false });
    expect(earlyHeld).toBe(true); // fast capture asks hold() and skips too
    expect(lateHeld).toBe(false);
  });

  it('off: every segment run writes, as on main', async () => {
    const { early, late } = await splitTurn({});
    await vi.waitFor(() => expect(early.write).toHaveBeenCalledTimes(1));
    expect(late.write).toHaveBeenCalledTimes(1);
    expect(
      turnHold(CLEAN, { services: {}, userText: 'x', userData: {} }, {}).superseded
    ).toBeNull();
  });

  it('a one-segment turn writes once, after it ends', async () => {
    const turn = callerTurnBuilder(undefined, ON);
    const only = turn.add('the tomatoes came in early');
    const run = runFor(only.text, only.key, ON);
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
    expect(run.write).not.toHaveBeenCalled(); // waits for the turn to end
    turn.end();
    await vi.waitFor(() => expect(run.write).toHaveBeenCalledTimes(1));
  });

  it('a turn that never ends decides after the wait; an unknown turn always writes', async () => {
    noteTurnWords('never-ends', 'hello there');
    let fire: (() => void) | undefined;
    const pending = keepsWrites('never-ends', 'hello there', (fn, ms) => {
      expect(ms).toBe(END_WAIT_MS);
      fire = fn;
    });
    fire?.();
    await expect(pending).resolves.toBe(true);
    await expect(keepsWrites('not-a-turn', 'anything')).resolves.toBe(true);
    await expect(keepsWrites(undefined, 'anything')).resolves.toBe(true);
  });
});
