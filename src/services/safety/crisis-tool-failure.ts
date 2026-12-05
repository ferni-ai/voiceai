/**
 * What a safety tool returns when it fails (#4744). Each crisis and human-transfer tool catches
 * its own error and hands back fallback words that still carry the crisis lines. Returned as
 * plain text, that fallback reads like a tool that worked: neither the model nor the tool status
 * reader can tell the call failed, so after a failed transfer the model may say a person is on
 * the way.
 *
 * CRISIS_TOOL_TYPED_FAILURE=on: the same words come back as `{ success: false, error: words }`,
 * the shape the tool status reader marks as failed. Off: the words alone, as on main. The words
 * are never changed here.
 *
 * @module services/safety/crisis-tool-failure
 */

import { flagOn, type Env } from '../../config/env-flag.js';

/** A failed safety tool's result: the fallback words, marked as a failure. */
interface CrisisToolFailure {
  success: false;
  error: string;
}

/** A safety tool's fallback `words` as its result: typed as a failure when the flag is on. */
export function safetyFallback(words: string, env?: Env): string | CrisisToolFailure {
  return flagOn('CRISIS_TOOL_TYPED_FAILURE', env) ? { success: false, error: words } : words;
}
