/**
 * A forgotten topic also closes open loops about it (#3995), so neither the
 * follow-up scheduler nor any open-loop surface keeps an item the caller asked
 * Ferni to forget.
 *
 * Memory (L3) may not import services/superhuman, so processes that run
 * forgetTopic install this port at start-up
 * (services/superhuman/semantic-intelligence/forget-open-loops-adapter.ts).
 * Closing is best effort: the topic is already recorded, and open-loop readers
 * filter via rememberedLoops, so a missing or failing port is logged with a
 * fixed reason (never topic words or caller names) and the forget still succeeds.
 *
 * @module memory/recall/forget-open-loops
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'forget-open-loops' });

export interface ForgetOpenLoopsPort {
  /** Closes the person's open loops whose text `about` matches; returns how many closed. */
  closeAbout: (userId: string, about: (text: string) => boolean, now: Date) => Promise<number>;
}

let port: ForgetOpenLoopsPort | undefined;

export function setForgetOpenLoopsPort(next: ForgetOpenLoopsPort | undefined): void {
  port = next;
}

/** Close open loops `about` matches. Never throws. */
export async function closeForgottenOpenLoops(
  userId: string,
  about: (text: string) => boolean,
  now: Date
): Promise<void> {
  if (!port) {
    log.warn({ reason: 'port-not-installed' }, 'Forgotten topic: open loops not closed');
    return;
  }
  try {
    const closed = await port.closeAbout(userId, about, now);
    if (closed > 0) log.info({ closed }, 'Forgotten topic: open loops closed');
  } catch (error) {
    log.warn(
      { reason: 'close-failed', error: String(error) },
      'Forgotten topic: open loops not closed'
    );
  }
}
