/**
 * How long Ferni's reply has been audible, for the heard-text commit (heard-text.ts).
 * It counts as the call-alert speaker does (call-alerts.ts keeps its own count for
 * now), except that it starts from the agent's state at attach: a reply already
 * playing when it attaches counts from then, where call-alerts.ts waits for the
 * next state change.
 *
 * Playout is the time LiveKit has the agent 'speaking' (playing through its
 * 'listening' too, utils/playing-through.ts, which holds the flip back from these
 * listeners until the audio really stops) and no soft pause holds the audio
 * (playout-hold.ts). A pause for the caller's voice stops the count, a resume
 * restarts it. `counts` narrows it further (a speech the reader owns); it is read
 * on every change, so a span closes when it turns false.
 *
 * @module agents/shared/playout-clock
 */

import { voice } from '@livekit/agents';
import { effectiveAgentState } from '../../utils/playing-through.js';
import { onPlayoutHeldChange, playoutHeld } from './playout-hold.js';

export interface PlayoutSession {
  readonly agentState?: string;
  on: (event: string, fn: (ev: unknown) => void) => unknown;
  off: (event: string, fn: (ev: unknown) => void) => unknown;
}

export interface PlayoutHooks {
  /** Only time this returns true for is counted (default: all playout). */
  counts?: () => boolean;
  /** A playing span opened. */
  onStart?: () => void;
  /** A playing span closed after `ms` of playout. */
  onSpan: (ms: number) => void;
}

export interface PlayoutClock {
  /** Close the open span now (onSpan), and reopen it at once if still playing. */
  flush: () => void;
  /** Close the open span and stop listening. */
  stop: () => void;
}

const newState = (ev: unknown): string | undefined => (ev as { newState?: string })?.newState;

/** Watch this call's playout; `hooks` hear each span as it opens and closes. */
export function watchPlayout(
  session: PlayoutSession,
  hooks: PlayoutHooks,
  now: () => number = () => Date.now()
): PlayoutClock {
  let speaking = effectiveAgentState(session) === 'speaking';
  let since: number | undefined;
  const tick = (): void => {
    const playing = speaking && !playoutHeld(session) && (hooks.counts?.() ?? true);
    if (playing && since === undefined) {
      since = now();
      hooks.onStart?.();
    } else if (!playing && since !== undefined) {
      const ms = now() - since;
      since = undefined;
      hooks.onSpan(ms);
    }
  };
  const onState = (ev: unknown): void => {
    speaking = newState(ev) === 'speaking';
    tick();
  };
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, onState);
  const offHold = onPlayoutHeldChange(session, tick);
  tick();
  return {
    flush() {
      if (since === undefined) return tick();
      const ms = now() - since;
      since = undefined;
      hooks.onSpan(ms);
      tick();
    },
    stop() {
      speaking = false;
      tick();
      session.off(voice.AgentSessionEventTypes.AgentStateChanged, onState);
      offHold();
    },
  };
}
