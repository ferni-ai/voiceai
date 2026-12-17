/**
 * The open-loops side of memory's forget port
 * (memory/recall/forget-open-loops.ts): a forgotten topic dismisses matching
 * open loops in cache and Firestore (#3995).
 *
 * @module services/superhuman/semantic-intelligence/forget-open-loops-adapter
 */

import { setForgetOpenLoopsPort, type ForgetOpenLoopsPort } from '../../../memory/index.js';
import { loadOpenLoops, saveOpenLoop } from './open-loops.js';

/**
 * Dismiss all open loops whose text matches `about` in cache and persistence.
 */
async function closeForgottenOpenLoopsForUser(
  userId: string,
  about: (text: string) => boolean
): Promise<number> {
  const loops = await loadOpenLoops(userId);
  let closed = 0;
  for (const loop of loops) {
    if (loop.status !== 'open') continue;
    const text = [
      loop.content,
      loop.context,
      loop.description,
      loop.resolution,
      loop.relatedPerson,
      loop.relatedTopic,
    ]
      .filter(Boolean)
      .join(' ');
    if (!about(text)) continue;
    loop.status = 'dismissed';
    await saveOpenLoop(userId, loop);
    closed++;
  }
  return closed;
}

const forgetOpenLoopsAdapter: ForgetOpenLoopsPort = {
  closeAbout: async (userId, about) => closeForgottenOpenLoopsForUser(userId, about),
};

/** Install the adapter; safe to call more than once. */
export function installForgetOpenLoopsPort(): void {
  setForgetOpenLoopsPort(forgetOpenLoopsAdapter);
}
