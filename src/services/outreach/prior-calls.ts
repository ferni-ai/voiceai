/**
 * ON_BEHALF_PRIOR_CALLS (#4469): before a call placed for the user is dispatched, how their
 * last one or two calls to the same number ended, from the user's own call results
 * (call-recall.ts resultsToPhone: the same records and phone match callStatus uses, nothing
 * past its expiry). Without it the next call knew nothing of the last: Ferni could not say
 * "I tried you Tuesday too".
 *
 * Owner decision (2026-11-29) is the whole contract: when each call was, how it ended, whether
 * a voicemail was left, and what the user asked Ferni to pass on or ask. Never anything the
 * person called said (no message, summary, transcript or outcome text) and no contact notes.
 * Each entry goes through the dispatch's own allowlist (on-behalf-dispatch.ts lastCallFrom);
 * a stored record is never copied. Logs: the call id and a count.
 *
 * @module services/outreach/prior-calls
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { errorClass } from '../../utils/error-class.js';
import type { CallRecords } from './call-status.js';
import {
  MAX_LAST_CALLS,
  lastCallFrom,
  type LastCall,
  type LastCallStatus,
  type OnBehalfDispatch,
} from './on-behalf-dispatch.js';

const log = createLogger({ module: 'PriorCalls' });

type Doc = Record<string, unknown>;

/** A stored result's status as the next call may know it; failed and unconfirmed are left out. */
const ENDED_AS: Readonly<Record<string, LastCallStatus>> = {
  completed: 'answered',
  voicemail: 'voicemail',
  no_answer: 'no_answer',
  busy: 'no_answer',
};

const part = (doc: Doc, key: string): Doc => {
  const value = doc[key];
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Doc) : {};
};

/** One stored result as an earlier call: four fields read by name, nothing else. */
function lastCallOf(doc: Doc): LastCall[] {
  const outcome = part(doc, 'outcome');
  const call = lastCallFrom({
    at: new Date(String(doc.capturedAt ?? '')).getTime(),
    status: ENDED_AS[String(outcome.status)], // anything else fails lastCallFrom's own check
    voicemailLeft: outcome.voicemailLeft,
    ownerPurpose: part(doc, 'request').purpose,
  });
  return call ? [call] : [];
}

/**
 * How long the read may hold the call before it is placed as before. The call has not started
 * ringing yet, so a short wait is not heard; a slow store must never delay the call itself.
 */
const PRIOR_CALLS_READ_MS = 1000;

/** Resolves undefined after `ms`, so a read that never answers places the call as before. */
function lateAfter(ms: number): { late: Promise<undefined>; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return { late, stop: () => clearTimeout(timer) };
}

/**
 * The dispatch with `lastCalls` when the flag is on and the user has results for this number;
 * otherwise the same object, so what is signed is main's. Never throws: a failed read, or one
 * slower than `readMs`, places the call as before.
 */
export async function withPriorCalls(
  dispatch: OnBehalfDispatch,
  now = Date.now(),
  records?: CallRecords,
  readMs = PRIOR_CALLS_READ_MS
): Promise<OnBehalfDispatch> {
  const { userId } = dispatch.requester;
  if (!flagOn('ON_BEHALF_PRIOR_CALLS') || !dispatch.contact.phone) return dispatch;
  let stop = (): void => undefined;
  try {
    // Loaded here, so with the flag off the call path loads nothing new. The limit starts after
    // it: it bounds the read, and a module's first load under load must not use it up.
    const { mayRecall, resultsToPhone } = await import('./call-recall.js');
    if (!mayRecall(userId)) return dispatch;
    const deadline = lateAfter(readMs);
    stop = deadline.stop;
    const read = resultsToPhone(userId, dispatch.contact.phone, now, records);
    read.catch(() => undefined); // a read that fails after the deadline is not an unhandled rejection
    const results = await Promise.race([read, deadline.late]);
    if (!results) {
      log.warn(
        { callId: dispatch.callId, readMs },
        'ON_BEHALF_PRIOR_CALLS: read too slow, placed as before'
      );
      return dispatch;
    }
    const lastCalls = results.flatMap(lastCallOf).slice(0, MAX_LAST_CALLS);
    log.info({ callId: dispatch.callId, lastCalls: lastCalls.length }, 'ON_BEHALF_PRIOR_CALLS');
    return lastCalls.length > 0 ? { ...dispatch, lastCalls } : dispatch;
  } catch (error) {
    log.warn(
      { callId: dispatch.callId, error: errorClass(error) },
      'ON_BEHALF_PRIOR_CALLS: records not read'
    );
    return dispatch;
  } finally {
    stop();
  }
}
