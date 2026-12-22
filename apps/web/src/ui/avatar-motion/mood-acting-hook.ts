/**
 * The small, always-loaded end of mood acting. The expression engine hands
 * each expression to `moodActing.act`; the runtime (mood-acting.ts, with its
 * table and springs) is loaded only when the moodActing switch is on, so it
 * stays out of the main bundle for everyone else.
 */
import { isMotionFlagOn } from '../../config/motion-flags.js';
import { createLogger } from '../../utils/logger.js';

const log = createLogger('MoodActing');

type Actor = (expression: string) => void;
let actor: Actor | null = null;

/** The runtime registers here when it starts, and clears it when it stops. */
export function setMoodActor(next: Actor | null): void {
  actor = next;
}

/** The expression engine calls this; it does nothing until mood acting runs. */
export const moodActing: { act: Actor } = { act: (e) => actor?.(e) };

/** Loads and starts mood acting when its switch is on. */
export function startMoodActing(): void {
  if (!isMotionFlagOn('moodActing')) return;
  import('./mood-acting.js')
    .then((m) => m.initMoodActing())
    .catch((error: unknown) => log.warn('Mood acting failed to load', { error }));
}
