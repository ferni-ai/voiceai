/**
 * Where the entry tells a call's TTFW watch (time-to-first-word.ts) who the
 * caller is. Kept apart from the watch so the entry's caller path does not
 * load the TTS gateway: this module imports nothing at run time.
 *
 * @module agents/shared/time-to-first-word-caller
 */
import type { ParticipantLike } from './time-to-first-word-record.js';

export interface CallerBinding {
  bindCaller: (sessionId: string, participant: ParticipantLike) => void;
}

/** Watch bindings per room, present only while a call timing watcher is active. */
const bindings = new WeakMap<object, Set<CallerBinding>>();

export function registerTtfwRoom(room: object, binding: CallerBinding): void {
  let set = bindings.get(room);
  if (!set) {
    set = new Set();
    bindings.set(room, set);
  }
  set.add(binding);
}

export function unregisterTtfwRoom(room: object, binding?: CallerBinding): void {
  if (!binding) {
    bindings.delete(room);
    return;
  }
  const set = bindings.get(room);
  if (!set) return;
  set.delete(binding);
  if (set.size === 0) bindings.delete(room);
}

/** The entry noted the caller: bind active room watches to the session (no-op when not watching). */
export function noteTtfwCaller(
  room: object,
  sessionId: string,
  participant: ParticipantLike
): void {
  const set = bindings.get(room);
  if (!set) return;
  for (const binding of set) binding.bindCaller(sessionId, participant);
}
