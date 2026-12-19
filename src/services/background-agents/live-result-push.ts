/**
 * Live background-result delivery helper (`LIVE_ASSISTANT_UPDATES`).
 *
 * Resolves the real LiveKit room name from `liveRoomFor(sessionId)` and, when the owner's
 * call is active in the same process with `LIVE_ASSISTANT_UPDATES=on`, speaks the update
 * immediately via `triggerVoiceCallback` without waiting for a room data round-trip.
 * Otherwise falls back to sending a reliable `background_result_complete` data packet to
 * the resolved LiveKit room.
 *
 * @module services/background-agents/live-result-push
 */

import { recordSessionAssistantUpdate } from '../../agents/multi-agent/frontier-voice-runtime.js';
import { flagOn } from '../../config/env-flag.js';
import { triggerVoiceCallback } from '../../tools/domains/simple-utilities/index.js';
import { liveRoomFor, liveSessionFor } from '../../tools/registry/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'LiveResultPush' });

export interface LiveBackgroundResult {
  readonly id: string;
  readonly type?: string;
  readonly userId?: string;
  readonly contactName?: string;
  readonly summary: string;
  readonly status?: string;
  readonly priority?: string;
  readonly requiresCallback?: boolean;
  readonly actionItems?: unknown;
}

async function trySpeakInProcess(
  sessionId: string,
  result: LiveBackgroundResult
): Promise<boolean> {
  const liveSession = liveSessionFor(sessionId);
  if (!liveSession || !flagOn('LIVE_ASSISTANT_UPDATES')) return false;
  const prefix = result.contactName ? `Update on ${result.contactName}` : 'Background update';
  const summaryLine = `${prefix}: ${result.summary}`;
  recordSessionAssistantUpdate(sessionId, summaryLine);
  const delivered = await triggerVoiceCallback({
    type: 'call_outcome',
    userId: result.userId ?? sessionId,
    message: summaryLine,
    priority: result.priority === 'urgent' ? 'high' : 'normal',
    context: { resultId: result.id, contactName: result.contactName },
    session: liveSession,
  });
  if (delivered) {
    log.info(
      { sessionId, resultId: result.id },
      'Spoke background result directly in live session'
    );
  }
  return delivered;
}

/** Attempt in-process live speech or LiveKit room data push for an active call. */
export async function pushBackgroundResultToActiveSession(
  sessionId: string,
  result: LiveBackgroundResult
): Promise<boolean> {
  try {
    if (await trySpeakInProcess(sessionId, result)) return true;

    const targetRoom = liveRoomFor(sessionId)?.name ?? sessionId;
    const livekitSdk = await import('livekit-server-sdk').catch(() => null);
    const {
      LIVEKIT_URL: url,
      LIVEKIT_API_KEY: apiKey,
      LIVEKIT_API_SECRET: apiSecret,
    } = process.env;
    if (!livekitSdk?.RoomServiceClient || !url || !apiKey || !apiSecret) return false;

    const roomService = new livekitSdk.RoomServiceClient(url, apiKey, apiSecret);
    const rooms = await roomService.listRooms([targetRoom]);
    if (rooms.length === 0) return false;

    const dataBytes = new TextEncoder().encode(
      JSON.stringify({
        type: 'background_result_complete',
        resultId: result.id,
        resultType: result.type,
        summary: result.summary,
        status: result.status,
        priority: result.priority,
        contactName: result.contactName,
        requiresCallback: result.requiresCallback,
        actionItems: result.actionItems,
        timestamp: Date.now(),
      })
    );
    // Never broadcast private background results to group-call guests: target owner only.
    const participants = await roomService.listParticipants(targetRoom).catch(() => []);
    const ownerIdentities = participants
      .map((p) => p.identity)
      .filter(
        (id) =>
          Boolean(id) &&
          !id.startsWith('guest-') &&
          !id.startsWith('sip_') &&
          !id.startsWith('agent-')
      );
    const sendOptions =
      ownerIdentities.length > 0 ? { destinationIdentities: ownerIdentities } : undefined;
    if (
      !sendOptions &&
      participants.some((p) => p.identity.startsWith('guest-') || p.identity.startsWith('sip_'))
    ) {
      log.warn(
        { sessionId, targetRoom, resultId: result.id },
        'Skipped room data push to protect guest privacy'
      );
      return false;
    }
    await roomService.sendData(
      targetRoom,
      dataBytes,
      livekitSdk.DataPacket_Kind.RELIABLE,
      sendOptions ?? {}
    );
    log.info({ sessionId, targetRoom, resultId: result.id }, 'Sent result to active session');
    return true;
  } catch (error) {
    log.debug({ error: String(error), sessionId }, 'Could not send to active session');
    return false;
  }
}
