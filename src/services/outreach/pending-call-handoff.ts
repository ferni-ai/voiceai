/**
 * PENDING_CALLS_VIA_DEFERRED: a proactive call that can't ring now waits in deferred_calls, whose
 * per-minute job (executeDueDeferredCalls) places it again through scheduleProactiveCall, so every
 * check (holds, pause, consent, calling hours) runs again at the dial. Off, these calls are saved
 * as 'pending' scheduled_calls rows, and nothing dials a 'pending' row:
 * - a dial that threw before anything rang (initiateCall);
 * - a quiet-hours delay with CALL_HOURS_GUARD off, or a start time still in the future.
 *
 * A thrown dial's retry waits 10 minutes, then 30; the third failed dial is final ('failed').
 * A call that rang busy or unanswered (Twilio's busy, no-answer, failed or canceled) is marked
 * 'failed' and never redialled, for any number: Ferni never redials on its own (the owner rule
 * in call-retry.ts).
 * A crisis text's "call me" whose dial throws is not retried: the retry would be stored without
 * the crisis mark (held-call.ts), so the row is 'failed' and nothing waits.
 *
 * @module services/outreach/pending-call-handoff
 */
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CallResult, ProactiveCallRequest, ScheduledCall } from './conversational-calls.js';
import { markedCrisisCallMe } from './held-call.js';
import { deferredCallRequest } from './outreach-pause.js';

const log = createLogger({ module: 'PendingCallHandoff' });

const MINUTE_MS = 60 * 1000;
/** The wait before the second and the third dial. */
const RETRY_BACKOFF_MS = [10 * MINUTE_MS, 30 * MINUTE_MS] as const;

export type TwilioCallStatus =
  'queued' | 'ringing' | 'in-progress' | 'completed' | 'busy' | 'failed' | 'no-answer' | 'canceled';

/** What a retry needs that the scheduled_calls row doesn't hold. Saved only with the flag on. */
export interface RetryOptions {
  maxDuration?: number;
  enableConversation?: boolean;
  voicemailFallback?: boolean;
  askedFor?: boolean;
  toContact?: boolean;
}

type CallStatus = ScheduledCall['status'];
type UpdateCallStatus = (
  callId: string,
  status: CallStatus,
  updates?: Record<string, unknown>
) => Promise<void>;

export const handoffEnabled = (): boolean => flagOn('PENDING_CALLS_VIA_DEFERRED');

/** The row's retry options, or none with the flag off (the row is saved as before). */
export function retryOptions(request: ProactiveCallRequest): RetryOptions | undefined {
  if (!handoffEnabled()) return undefined;
  const { maxDuration, enableConversation, voicemailFallback, toContact } = request;
  const { askedFor } = deferredCallRequest(request); // their own "call me" stays theirs
  return { maxDuration, enableConversation, voicemailFallback, askedFor, toContact };
}

/** Wait in deferred_calls until `at`; the deferral's id. */
async function handOff(request: ProactiveCallRequest, at: Date): Promise<string> {
  const { deferCall } = await import('./deferred-calls.js');
  const call = { kind: 'proactive' as const, request: deferredCallRequest(request) };
  const decision = { allowed: false, at, timezone: 'UTC', source: 'fallback' as const };
  return (await deferCall(request.userId, call, decision)).id;
}

/** Flag on: a call due later waits in deferred_calls (scheduled, under the deferral's id), never as a 'pending' row. */
export async function deferLater(
  request: ProactiveCallRequest,
  at: Date
): Promise<CallResult | undefined> {
  if (!handoffEnabled() || at.getTime() <= Date.now()) return undefined;
  return { success: true, callId: await handOff(request, at), status: 'scheduled' };
}

/** The dials that already failed: a retry carries them, a new call has none. */
export const priorAttempts = (request: ProactiveCallRequest): number => request.attempts ?? 0;

async function fail(
  call: ScheduledCall,
  attempts: number,
  outcome: string,
  update: UpdateCallStatus
): Promise<CallStatus> {
  await update(call.id, 'failed', { attempts, completedAt: new Date().toISOString(), outcome });
  return 'failed';
}

/** Dial number `attempts` failed: the next waits in deferred_calls, or the row is 'failed'. */
async function retryOrFail(
  call: ScheduledCall,
  attempts: number,
  outcome: string,
  update: UpdateCallStatus
): Promise<CallStatus> {
  if (attempts >= call.maxAttempts) return fail(call, attempts, outcome, update);
  const { userId, phoneNumber, message, ssml, personaId, reason } = call;
  const request = {
    userId,
    phoneNumber,
    message,
    ssml,
    personaId,
    reason,
    ...call.retry,
    attempts,
  };
  const wait = RETRY_BACKOFF_MS[Math.min(attempts, RETRY_BACKOFF_MS.length) - 1];
  try {
    const deferredAs = await handOff(request, new Date(Date.now() + wait));
    await update(call.id, 'deferred', { attempts, deferredAs });
    return 'deferred';
  } catch (error) {
    log.warn({ callId: call.id, error: String(error) }, 'Could not defer the retry');
    return fail(call, attempts, 'retry_not_deferred', update);
  }
}

/** initiateCall threw before anything rang. */
export async function settleThrownDial(
  call: ScheduledCall,
  update: UpdateCallStatus
): Promise<void> {
  const attempts = call.attempts + 1;
  if (handoffEnabled() && call.retry) {
    // A crisis "call me" is not retried: stored, the retry would lose its crisis mark
    if (markedCrisisCallMe(call)) await fail(call, attempts, 'crisis_call_me_not_retried', update);
    else await retryOrFail(call, attempts, 'max_attempts_reached', update);
    return;
  }
  // Off, as before: a 'pending' row is never dialled
  if (attempts < call.maxAttempts) await update(call.id, 'pending', { attempts });
  else await fail(call, attempts, 'max_attempts_reached', update);
}

/** Twilio's status callback said the call didn't connect: the row's next status. */
export function missedCallStatus(call: ScheduledCall): CallStatus {
  // On: 'failed', never redialled (call-retry.ts: Ferni never redials on its own). Off, as before.
  if (handoffEnabled()) return 'failed';
  return call.attempts < call.maxAttempts ? 'pending' : 'failed';
}
