/**
 * Ferni's reply still audible while the SDK already reads the agent as 'listening'
 * (BARGE_IN_PAUSE_HOLD, multi-agent/resume-buffer.ts).
 *
 * LiveKit's barge-in pause moves the agent state to 'listening' at once. With the hold
 * the pause waits, so the reply plays on for up to PAUSE_HOLD_MS (and, when the caller goes
 * quiet, until LiveKit resumes). Everything that reads "is Ferni speaking" would read false
 * for that long: the crisis fast path would be blind, and a "yes" over the read-back would
 * count as consent. This module keeps one flag per call, and holds back the flip itself
 * from every agent_state_changed listener until the audio has really stopped.
 *
 * @module utils/playing-through
 */

type Listener = () => void;

/**
 * The flag lapses this long after the reply's last audio frame (every frame the reply sends
 * re-arms it): 750 ms hold, plus the room's 500 ms queue, plus margin. A dropped track or a
 * playout end that never comes must not leave Ferni "speaking" to the never-silent and dead-air
 * timers, or arm barge-in for nothing.
 */
export const PLAYING_THROUGH_IDLE_MS = 3000;

const through = new WeakMap<object, ReturnType<typeof setTimeout>>();
const listeners = new WeakMap<object, Set<Listener>>();

/** Mark this call's reply as playing through the SDK's 'listening' (true), or really stopped (false). */
export function setPlayingThrough(session: object, on: boolean): void {
  if (through.has(session) === on) return;
  if (on) {
    through.set(session, lapseTimer(session));
  } else {
    clearTimeout(through.get(session));
    through.delete(session);
  }
  for (const fn of [...(listeners.get(session) ?? [])]) fn();
}

function lapseTimer(session: object): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => setPlayingThrough(session, false), PLAYING_THROUGH_IDLE_MS);
  timer.unref?.();
  return timer;
}

/** The reply sent another audio frame: it is still flowing, so the lapse starts over. */
export function touchPlayingThrough(session: object): void {
  const timer = through.get(session);
  if (!timer) return;
  clearTimeout(timer);
  through.set(session, lapseTimer(session));
}

export function playingThrough(session: object): boolean {
  return through.has(session);
}

/** Ferni is audible: the SDK says speaking, or his reply is playing through its 'listening'. */
export function agentAudible(session: { agentState?: string }): boolean {
  return session.agentState === 'speaking' || playingThrough(session);
}

/** The SDK's agent state, except 'speaking' while the reply plays through its 'listening'. */
export function effectiveAgentState(session: { agentState?: string }): string | undefined {
  return playingThrough(session) ? 'speaking' : session.agentState;
}

function onPlayingThroughChange(session: object, fn: Listener): void {
  const set = listeners.get(session) ?? new Set<Listener>();
  listeners.set(session, set.add(fn));
}

interface StateFlip {
  oldState?: string;
  newState?: string;
}
type Emit = (event: string | symbol, ...args: unknown[]) => boolean;

const shimmed = new WeakSet<object>();

/**
 * Hold back the SDK's flip out of 'speaking' while the reply plays through, so no
 * agent_state_changed listener sees Ferni leave before his audio does.
 *
 * - the flip is kept; when playing-through ends it is emitted with the SDK's state of that moment
 *   (or dropped if the SDK is back to 'speaking': listeners never saw the reply leave);
 * - the SDK's own return to 'speaking' while a flip is held is swallowed (no second "started").
 */
export function deferStateFlipWhilePlayingThrough(session: object): void {
  const target = session as { emit?: Emit; agentState?: string };
  if (typeof target.emit !== 'function' || shimmed.has(session)) return;
  shimmed.add(session);
  const emit = target.emit.bind(session);
  let held: (StateFlip & Record<string, unknown>) | undefined;

  onPlayingThroughChange(session, () => {
    if (playingThrough(session)) return;
    const flip = held;
    held = undefined;
    const now = target.agentState;
    if (flip && now !== 'speaking') emit('agent_state_changed', { ...flip, newState: now });
  });

  target.emit = (event, ...args) => {
    if (event !== 'agent_state_changed' || !playingThrough(session)) return emit(event, ...args);
    const flip = args[0] as (StateFlip & Record<string, unknown>) | undefined;
    if (!flip) return emit(event, ...args);
    if (flip.newState === 'speaking') {
      if (!held) return emit(event, ...args);
      held = undefined; // back to speaking: the held flip never happened
      setPlayingThrough(session, false);
      return true;
    }
    if (held || flip.oldState === 'speaking') {
      held = { ...(held ?? flip), newState: flip.newState };
      return true;
    }
    return emit(event, ...args);
  };
}
