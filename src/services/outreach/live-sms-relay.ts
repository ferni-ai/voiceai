/**
 * Relay an inbound SMS from a saved contact into the owner's active LiveKit call
 * so Ferni can let the user know mid-conversation ("Hey, Mom just texted back...").
 *
 * Strictly gated behind `LIVE_ASSISTANT_UPDATES` (off by default).
 * Privacy: delivers ONLY to the verified owner identity + the room's LiveKit agent
 * participant (`agent-*`), never to guests in a shared room.
 *
 * @module services/outreach/live-sms-relay
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import { last4 } from './checkin-replies.js';

const log = createLogger({ module: 'LiveSmsRelay' });

interface InboundSmsRelayInput {
  readonly userId: string;
  readonly contactName: string;
  readonly body: string;
  readonly messageSid?: string;
}

interface RoomServiceLike {
  listRooms: () => Promise<Array<{ name?: string }> | undefined>;
  listParticipants: (room: string) => Promise<Array<{ identity?: string }>>;
  sendData: (
    room: string,
    data: Uint8Array,
    kind: number,
    options: { destinationIdentities: string[] }
  ) => Promise<void>;
}

async function findOwnerDestinations(
  roomService: RoomServiceLike,
  userId: string
): Promise<{ roomName: string; destinations: string[] } | null> {
  const activeRooms = await roomService.listRooms();
  if (!activeRooms || activeRooms.length === 0) return null;
  for (const room of activeRooms) {
    if (!room.name) continue;
    // eslint-disable-next-line no-await-in-loop -- find first active room containing the owner
    const participants = await roomService.listParticipants(room.name).catch(() => []);
    if (!participants.some((p) => p.identity === userId)) continue;
    const agentIdentities = participants
      .map((p) => p.identity)
      .filter(
        (id): id is string => typeof id === 'string' && /^agent[-_]/.test(id) && id !== userId
      );
    return { roomName: room.name, destinations: [userId, ...agentIdentities] };
  }
  return null;
}

async function relayContactSmsToLiveCall(
  input: InboundSmsRelayInput,
  env: Env = process.env
): Promise<boolean> {
  if (!flagOn('LIVE_ASSISTANT_UPDATES', env) || !isMemberIdentity(input.userId)) return false;

  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: apiKey, LIVEKIT_API_SECRET: apiSecret } = env;
  if (!url || !apiKey || !apiSecret) return false;

  try {
    const livekitSdk = await import('livekit-server-sdk').catch(() => null);
    if (!livekitSdk?.RoomServiceClient) return false;
    const roomService = new livekitSdk.RoomServiceClient(url, apiKey, apiSecret);
    const target = await findOwnerDestinations(roomService, input.userId);
    if (!target) return false;

    const payload = new TextEncoder().encode(
      JSON.stringify({
        type: 'inbound_sms_reply',
        eventId: input.messageSid ?? `sms-${Date.now()}`,
        contactName: input.contactName,
        summary: input.body.trim().slice(0, 280),
        timestamp: Date.now(),
      })
    );
    await roomService.sendData(target.roomName, payload, livekitSdk.DataPacket_Kind.RELIABLE, {
      destinationIdentities: target.destinations,
    });
    log.info({ userId: input.userId }, 'Relayed inbound contact SMS into active LiveKit call');
    return true;
  } catch (error) {
    log.debug({ error: String(error) }, 'Skipped live SMS relay');
    return false;
  }
}

interface ContactTimingPort {
  readonly findContactByPhone: (
    phone: string
  ) => Promise<{ userId: string; contactId: string; contactName: string } | null>;
  readonly markContactResponded: (
    userId: string,
    contactId: string,
    respondedAt: Date
  ) => Promise<{ updated: boolean }>;
}

/** Update ML contact timing and push a live mid-call notification when a saved contact replies. */
export async function handleContactSmsResponse(
  fromPhone: string,
  body: string,
  messageSid: string | undefined,
  contacts: ContactTimingPort
): Promise<void> {
  try {
    const contactLookup = await contacts.findContactByPhone(fromPhone);
    if (!contactLookup) return;
    void relayContactSmsToLiveCall({
      userId: contactLookup.userId,
      contactName: contactLookup.contactName,
      body,
      messageSid,
    });
    const mlResult = await contacts.markContactResponded(
      contactLookup.userId,
      contactLookup.contactId,
      new Date()
    );
    if (mlResult.updated) {
      log.info(
        { contactId: contactLookup.contactId, userId: contactLookup.userId },
        '📊 ML timing model updated - contact responded to outreach'
      );
    }
  } catch (mlError) {
    log.warn(
      { error: mlError, phoneLast4: last4(fromPhone) },
      'Failed to update ML timing for contact response'
    );
  }
}
