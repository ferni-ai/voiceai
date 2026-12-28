/**
 * OWNER_MESSAGE_CALLS_LIVE=on. A one-way message call to the account's own
 * verified phone (a reminder call, a notification, an outreach nudge: every
 * caller of callWithPersonaVoice) rings with the persona's live agent instead
 * of playing one recorded line and hanging up. The person can answer back,
 * and the agent knows why it called (the message rides in the signed dispatch).
 *
 * Calls to anyone else keep the recorded message: the live agent speaks as the
 * account holder's companion only to the account holder (canRingLive).
 * If the live dial fails outright (SIP or dispatch error), the recorded call
 * goes out instead, so the message is never lost.
 *
 * @module services/outreach/owner-message-call
 */
import { randomUUID } from 'node:crypto';
import { flagOn } from '../../config/env-flag.js';
import { runBackground } from '../../utils/background-task.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'OwnerMessageCall' });

export interface OwnerMessageCall {
  toPhone: string;
  message: string;
  personaId: string;
  /** The account the call is for: the caller's ownerUid, else its userId. */
  userId?: string;
}

/** What callWithPersonaVoice returns, for a live call. */
export interface LiveMessageCallResult {
  success: true;
  message: string;
  usedCartesiaVoice: true;
  live: true;
}

/**
 * Rings the owner live, or returns null so the caller plays its recorded
 * message as before (flag off, no account, SIP not configured, or not the
 * account's verified phone). `playInstead` places that recorded call; it runs
 * only when the live dial fails outright.
 */
export async function ringOwnerLive(
  call: OwnerMessageCall,
  playInstead: () => Promise<unknown>
): Promise<LiveMessageCallResult | null> {
  if (!flagOn('OWNER_MESSAGE_CALLS_LIVE') || !call.userId) return null;
  // Loaded only with the flag on: voice-call.ts imports this on every call it places
  const [{ toE164 }, { canRingLive, liveCallReason }, { placeSelfCall }] = await Promise.all([
    import('./checkin-replies.js'),
    import('./live-agent-call.js'),
    import('./proactive-channels/self-call.js'),
  ]);
  const phone = toE164(call.toPhone);
  if (!phone || !(await canRingLive(call.userId, phone))) return null;
  const { userId, personaId } = call;
  const sourceId = `message-${randomUUID()}`;
  const trigger = {
    kind: 'reminder' as const,
    reason: liveCallReason(call.message, false),
    sourceId,
  };
  const ring = async (): Promise<void> => {
    let outcome: string;
    try {
      outcome = await placeSelfCall(userId, phone, trigger, undefined, personaId);
    } catch (error) {
      log.warn({ userId, sourceId, error: String(error) }, 'Owner message call: live dial threw');
      outcome = 'failed';
    }
    log.info({ userId, sourceId, personaId, outcome }, 'Owner message call rang live');
    if (outcome === 'failed') await playInstead();
  };
  runBackground(ring(), { task: 'ringOwnerLive', userId });
  return { success: true, message: 'Calling you now, live.', usedCartesiaVoice: true, live: true };
}
