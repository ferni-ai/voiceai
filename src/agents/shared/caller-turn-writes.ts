/**
 * One caller turn, one set of writes (#3997).
 *
 * The turn context pusher (multi-agent/turn-intelligence.ts) runs the turn handler once for each
 * final transcript segment, each time with the turn's words so far, so a sentence the
 * speech-to-text split in three was learned from, mined for open loops and captured into memory
 * three times, twice from a fragment. With TURN_WRITES_ONCE on, the caller turn builder notes each
 * turn's words as they grow and when the turn ends (multi-agent/caller-turn-builder.ts), and a
 * run's writers first ask `keepsWrites`: once the turn has ended, is this run's text still the
 * turn's whole text? Only that run writes. The writers already run in the background, so the
 * reply never waits on this.
 *
 * A turn that never ends here (the caller hung up mid-turn) settles after END_WAIT_MS on the same
 * question. Unknown turns (no key: the single-agent path) always write, as before.
 *
 * @module agents/shared/caller-turn-writes
 */
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'caller-turn-writes' });

/** How long a run waits for its turn to end before it decides on the words it has. */
export const END_WAIT_MS = 15_000;
/** Turns kept; the oldest are dropped past this (keys are per turn, calls are short). */
const MAX_TURNS = 2_000;

interface TurnWords {
  text: string;
  ended: boolean;
  waiters: Array<() => void>;
}

const turns = new Map<string, TurnWords>();

function turnOf(key: string): TurnWords {
  let turn = turns.get(key);
  if (!turn) {
    turn = { text: '', ended: false, waiters: [] };
    turns.set(key, turn);
    if (turns.size > MAX_TURNS) turns.delete(turns.keys().next().value as string);
  }
  return turn;
}

/** The turn named `key` now has these words (the builder's text so far). */
export function noteTurnWords(key: string, text: string): void {
  turnOf(key).text = text;
}

/** The turn named `key` ended: Ferni thinks or speaks. */
export function endTurnWords(key: string): void {
  const turn = turnOf(key);
  turn.ended = true;
  for (const wake of turn.waiters.splice(0)) wake();
}

type SetTimer = (fn: () => void, ms: number) => unknown;

/**
 * Whether the run of the turn named `key` with `text` writes: true once the turn has ended (or
 * END_WAIT_MS passed) and `text` is still the turn's whole words. True for a turn never noted.
 */
export async function keepsWrites(
  key: string | undefined,
  text: string,
  setTimer: SetTimer = (fn, ms) => setTimeout(fn, ms)
): Promise<boolean> {
  const turn = key === undefined ? undefined : turns.get(key);
  if (!turn) return true;
  if (!turn.ended) {
    await new Promise<void>((resolve) => {
      turn.waiters.push(resolve);
      setTimer(resolve, END_WAIT_MS);
    });
  }
  const kept = turn.text === text.trim();
  log.debug({ kept, ended: turn.ended }, 'TURN_WRITES_ONCE');
  return kept;
}
