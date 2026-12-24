/**
 * Saves each line of a call as it is said, never for a held call or caller (utils/minor-care.ts:
 * memoryHeld, userHeld).
 *
 * A call also counts as held while a sexual-topic read of its latest turn runs, so a line said
 * in that window used to be dropped for good, even when the read found nothing. With
 * SAVE_TURNS_AFTER_READS=on the line waits for the call's reads and then follows their answer:
 * saved when nothing holds the call or caller, dropped when something does. What holds a call
 * is unchanged.
 *
 * @module services/session/turn-saver
 */
import { flagOn } from '../../config/env-flag.js';
import { errorFields } from '../../utils/error-class.js';
import { heldReadsSettled, memoryHeld, userHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'turn-saver' });

interface TurnSaver<T> {
  /** Save this line now, once the call's reads settle, or not at all. Never throws. */
  save: (turn: T) => void;
  /** Resolves when every line that waited for a read has been written or dropped. */
  settled: () => Promise<void>;
}

/** One call's saver. `write` stores one line. */
export function createTurnSaver<T>(call: {
  sessionId: string;
  userId: string | undefined;
  write: (turn: T) => Promise<void>;
}): TurnSaver<T> {
  const { sessionId, userId } = call;
  const waiting = new Set<Promise<void>>();
  const held = (): boolean => memoryHeld(sessionId) || userHeld(userId);
  /** The reads that hold the call for now, or null: nothing to wait for. */
  const reads = (): Promise<void> | null => (held() ? heldReadsSettled(sessionId) : null);

  const write = async (turn: T): Promise<void> => {
    try {
      await call.write(turn);
    } catch (error) {
      log.warn({ ...errorFields(error), sessionId }, 'Turn not saved: the write failed');
    }
  };
  const drop = (waited: boolean): void =>
    log.info({ sessionId, waited }, 'Turn not saved: the call or caller is held');

  const saveAfterReads = async (turn: T, running: Promise<void>): Promise<void> => {
    // The next turn's read can start before this one's ends. Each read is bounded.
    for (let read: Promise<void> | null = running; read; read = reads()) await read;
    if (held()) drop(true);
    else await write(turn);
  };

  return {
    save: (turn) => {
      if (!held()) return void write(turn);
      const running = flagOn('SAVE_TURNS_AFTER_READS') ? reads() : null;
      if (!running) return drop(false);
      const saving = saveAfterReads(turn, running);
      waiting.add(saving);
      void saving.finally(() => waiting.delete(saving));
    },
    settled: async () => void (await Promise.all(waiting)),
  };
}
