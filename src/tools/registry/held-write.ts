/**
 * Whether a tool's write may land in the call it runs in: never on a call writeHeld holds (a care
 * or crisis hold on the session, a held user, or a placeholder id under MINOR_CARE), nor while
 * crisis risk is noted on the call or a crisis read is still running (crisisRiskThisCall).
 *
 * The session is the live call's (liveSessionIdOf: LiveKit's run context), falling back to the id
 * the tool was built with. The default tool path builds tools with no sessionId, so a check on the
 * built id alone saw no hold there (lane C on #6333 and #6336, 2026-12-26: a crisis-risk call and a
 * try-first call both saved a goal).
 *
 * @module tools/registry/held-write
 */
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { crisisRiskThisCall } from '../../services/safety/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { liveSessionIdOf } from './live-session.js';

/** `opts` is the SDK's second execute() argument; `builtSessionId` the id the tool was built with. */
export function toolWriteHeld(
  opts: unknown,
  builtSessionId: string | undefined,
  userId: string | undefined
): boolean {
  const sessionId = liveSessionIdOf(opts) ?? builtSessionId;
  if (writeHeld(userId, sessionId)) return true;
  return sessionId !== undefined && crisisRiskThisCall(sessionId);
}
