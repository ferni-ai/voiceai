/**
 * The note for a call that keeps nothing (EPHEMERAL_CALL, frontier move 73).
 *
 * Such a call runs under a throwaway `ephemeral:` subject that is erased when the call
 * ends (agents/voice-agent/ephemeral-call.ts), so a promise to remember, remind or follow
 * up would be a false one, and the caller's linked services and saved memories aren't
 * reachable. Each turn this note takes the place of the service-availability note, so the
 * model says what is true: this call isn't kept, and it starts fresh.
 *
 * The spoken answer makes no promise about what is kept in a crisis: a call with no signed
 * owner keeps nothing at all. What is kept in danger is said up front by the app's switch,
 * which knows whether the caller is signed in. Crisis help comes first either way.
 *
 * Only an `ephemeral:` id gets the note, and only EPHEMERAL_CALL mints one.
 *
 * @module agents/processors/injection-builders/keeps-nothing-note
 */
import { nonAccountPrefixOf } from '../../../utils/synthetic-user.js';
import type { ContextInjection } from '../types.js';

/** The answer when they ask whether this call is kept */
export const NOT_KEPT_LINE = "Nothing from this call is kept. It's just for right now.";

const NOTE: ContextInjection = {
  category: 'service_availability',
  content: `[🔒 THIS CALL KEEPS NOTHING]
The caller chose a call with no memory. Nothing from it is kept after the call, and you won't remember it next time.
- Never offer or promise to remember, save, note, remind, schedule or follow up on anything from this call.
- If they ask you to remember something or set a reminder, say kindly that this call isn't kept, so you can't hold onto it, and they can tell you again on a regular call.
- Their saved memories and linked services (calendar, email, music, banking) can't be used on this call. If they mention something from before, say this call starts fresh and ask them to fill you in.
- If they ask whether this call is kept, say: "${NOT_KEPT_LINE}"
- Safety comes first, exactly as on any call. Never hold back crisis help or a crisis line because of this.`,
  priority: 85,
};

/** The note when this call's subject is a throwaway one that keeps nothing, else null */
export function keepsNothingNote(userId: string | undefined): ContextInjection | null {
  return userId && nonAccountPrefixOf(userId) === 'ephemeral:' ? NOTE : null;
}
