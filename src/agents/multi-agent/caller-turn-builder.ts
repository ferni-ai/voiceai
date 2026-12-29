/**
 * The caller turn the turn context pusher (turn-intelligence.ts) is building: its words, one final
 * transcript segment at a time, and its name (CALLER_TURN_KEY, shared/caller-turn-count.ts), a
 * fresh key from the turn's first segment until Ferni thinks or speaks.
 *
 * CRISIS_HOLD_FOLLOWS_REPLY (off by default): the reply gate's read is filed under the turn that
 * has the words it read, so the turn handler's memory writers wait for the gate's read of their
 * own turn (utils/crisis-memory-hold.ts). With the flag on, each new name is noted for the call
 * the moment it is made, with the turn's words as its finals add them, and an interim or
 * preflight segment opens the turn too: LiveKit starts a preemptive
 * reply, which the gate reads, on a preflight before the first final. Flag off, names are made
 * exactly as before it.
 *
 * TURN_WRITES_ONCE (off by default): the turn's words and its end are noted too, so only the run
 * with the turn's whole words writes (shared/caller-turn-writes.ts).
 *
 * @module agents/multi-agent/caller-turn-builder
 */

import { randomUUID } from 'node:crypto';
import { flagOn } from '../../config/env-flag.js';
import { callerTurnNoter } from '../../utils/crisis-memory-hold.js';
import { endTurnWords, noteTurnWords } from '../shared/caller-turn-writes.js';

export interface CallerTurnBuilder {
  /** An interim or preflight segment: opens the turn's name, with the flag on only. */
  heard: () => void;
  /** A final segment joins the turn: the turn's words so far and its name. */
  add: (segment: string) => { text: string; key: string };
  /** Ferni thinks or speaks: the turn ended. */
  end: () => void;
}

/** `sessionId`: the call whose turns are named; none, the names are noted nowhere. */
export function callerTurnBuilder(
  sessionId?: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): CallerTurnBuilder {
  const noteKey = callerTurnNoter(sessionId, env);
  const writesOnce = flagOn('TURN_WRITES_ONCE', env);
  let text = '';
  let key = '';
  let open = false;
  const opened = (): string => {
    if (open) return key;
    [key, open] = [randomUUID(), true];
    noteKey?.(key);
    return key;
  };
  return {
    heard: () => void (noteKey && opened()),
    add: (segment) => {
      const turnKey = opened();
      text = `${text} ${segment.trim()}`.trim();
      noteKey?.(turnKey, text); // the turn's words so far: the gate's read is filed by them
      if (writesOnce) noteTurnWords(turnKey, text);
      return { text, key: turnKey };
    },
    end: () => {
      if (writesOnce && open) endTurnWords(key);
      [text, open] = ['', false];
    },
  };
}
