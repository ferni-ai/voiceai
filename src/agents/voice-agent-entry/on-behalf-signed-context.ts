/**
 * What a signed on-behalf dispatch adds to the call's outbound context, decided once per call
 * where the agent job reads its dispatch (metadata-parser.ts): who the person called is to the
 * user and what the user said (ON_BEHALF_FULL_CONTEXT, on-behalf-full-context.ts), and how the
 * last calls to this number ended (ON_BEHALF_PRIOR_CALLS, #4469). `signedRaw` is the job
 * metadata only when its signature verified; room metadata merged into the parsed object is
 * never read here. Both flags off, the context is the one the parser built. The prompt
 * (outbound-call-context.ts) reads only what this sets, never the flags.
 *
 * @module agents/voice-agent-entry/on-behalf-signed-context
 */

import { flagOn } from '../../config/env-flag.js';
import { priorCallsIn } from '../../services/outreach/on-behalf-dispatch.js';
import { fullContextOf, type OnBehalfContextFields } from './on-behalf-full-context.js';

export function signedCallContextOf<T extends OnBehalfContextFields>(
  placed: T,
  signedRaw: string | undefined
) {
  const context = flagOn('ON_BEHALF_FULL_CONTEXT')
    ? { ...placed, ...fullContextOf(signedRaw, placed) }
    : placed;
  if (!signedRaw || !flagOn('ON_BEHALF_PRIOR_CALLS')) return context;
  const { lastCalls, timezone } = priorCallsIn(signedRaw);
  return lastCalls.length > 0 ? { ...context, lastCalls, lastCallsZone: timezone } : context;
}
