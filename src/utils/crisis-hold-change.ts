/**
 * Lifts and re-holds of a provisional crisis memory hold (utils/crisis-memory-hold.ts,
 * CRISIS_TIMEOUT_HOLD_RELEASE), for the writers that keep lines said while it held
 * (services/safety/crisis-hold-lift.ts, CRISIS_HELD_LINES_REPLAY). Carries no words.
 *
 * @module utils/crisis-hold-change
 */
import { errorFields } from './error-class.js';
import { createLogger } from './safe-logger.js';

const log = createLogger({ module: 'crisis-hold-change' });

/** A provisional hold lifted (`unread`: a turn whose read gave no verdict) or stands again. */
export type HoldChange =
  | { change: 'lifted'; sessionId: string; unread: (words: string) => boolean }
  | { change: 'stands'; sessionId: string };
const holdListeners = new Set<(event: HoldChange) => void>();

/** Hear lifts and re-holds. Returns the unsubscribe. */
export function onCrisisHoldChange(listener: (event: HoldChange) => void): () => void {
  holdListeners.add(listener);
  return () => void holdListeners.delete(listener);
}

export function emitHoldChange(event: HoldChange): void {
  for (const listener of holdListeners) {
    try {
      listener(event);
    } catch (error) {
      log.warn(errorFields(error), 'Crisis hold listener failed'); // never the message
    }
  }
}
