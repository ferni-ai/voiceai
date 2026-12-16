/**
 * Live SIP & Room-Bridging Implementation for Chief-of-Staff Tools (`CHIEF_OF_STAFF_LIVE_SIP`).
 *
 * Replaces dry-run stubs in `human-assistant-wiring.ts` with real gated LiveKit SIP dialing
 * (`dialGatedSipParticipant`) and live room participant bridging / teardown (`RoomServiceClient`):
 * - `dialSwarmSipLeg`: dials a real outbound SIP participant into a per-leg room when
 *   `CHIEF_OF_STAFF_LIVE_SIP=on` and LiveKit SIP trunk credentials are present; fails closed
 *   cleanly with an explicit reason when disabled or unconfigured (never fakes success).
 * - `cancelSwarmSipLeg`: removes losing SIP legs via `RoomServiceClient.removeParticipant`.
 * - `bridgeWarmTransferLive`: moves or dials the representative into the owner's live room
 *   and sends an owner-only `warm_transfer_connected` notice over the LiveKit data channel.
 *
 * @module agents/multi-agent/chief-of-staff-sip-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'ChiefOfStaffSipBridge' });

export function chiefOfStaffLiveSipOn(env: Env = process.env): boolean {
  return flagOn('CHIEF_OF_STAFF_LIVE_SIP', env);
}

export interface LiveSipCredentials {
  readonly livekitUrl: string;
  readonly livekitApiKey: string;
  readonly livekitApiSecret: string;
  readonly trunkId: string;
}

export function resolveLiveSipCredentials(env: Env = process.env): LiveSipCredentials | null {
  const livekitUrl = env.LIVEKIT_URL?.trim();
  const livekitApiKey = env.LIVEKIT_API_KEY?.trim();
  const livekitApiSecret = env.LIVEKIT_API_SECRET?.trim();
  const trunkId = (env.OUTBOUND_SIP_TRUNK_ID ?? env.LIVEKIT_SIP_TRUNK_ID)?.trim();
  if (!livekitUrl || !livekitApiKey || !livekitApiSecret || !trunkId) return null;
  return { livekitUrl, livekitApiKey, livekitApiSecret, trunkId };
}

export type GatedSipDialFn = (params: {
  livekitUrl: string;
  livekitApiKey: string;
  livekitApiSecret: string;
  trunkId: string;
  phone: string;
  roomName: string;
  options: Record<string, unknown>;
  userId: string;
}) => Promise<{ participantId: string }>;

export interface SwarmSipLegDeps {
  readonly dialGatedSip: GatedSipDialFn;
  readonly removeParticipant?: (roomName: string, identity: string) => Promise<void>;
  readonly env?: Env;
}

export interface SwarmSipLegOutcome {
  readonly objectiveAchieved: boolean;
  readonly summary: string;
  readonly roomName?: string;
  readonly participantId?: string;
}

/** Dial one real gated outbound SIP leg for a parallel call swarm. */
export async function dialSwarmSipLeg(
  params: {
    readonly swarmId: string;
    readonly legId: string;
    readonly userId: string;
    readonly targetName: string;
    readonly phone: string;
    readonly objective: string;
  },
  deps: SwarmSipLegDeps
): Promise<SwarmSipLegOutcome> {
  const env = deps.env ?? process.env;
  if (!chiefOfStaffLiveSipOn(env)) {
    return {
      objectiveAchieved: false,
      summary: `Live SIP dialing disabled (CHIEF_OF_STAFF_LIVE_SIP=off) for ${params.targetName}`,
    };
  }
  const creds = resolveLiveSipCredentials(env);
  if (!creds) {
    return {
      objectiveAchieved: false,
      summary: `Outbound SIP trunk not configured for ${params.targetName}`,
    };
  }
  const roomName = `${params.swarmId}_${params.legId}`;
  const participantIdentity = `sip_${params.legId}`;
  const dialed = await deps.dialGatedSip({
    ...creds,
    phone: params.phone,
    roomName,
    userId: params.userId,
    options: {
      participantIdentity,
      participantName: params.targetName,
      participantMetadata: JSON.stringify({
        swarmId: params.swarmId,
        objective: params.objective,
      }),
      playDialtone: false,
    },
  });
  log.info(
    { swarmId: params.swarmId, legId: params.legId, roomName, participantId: dialed.participantId },
    'CHIEF_OF_STAFF_SWARM_SIP_DIALED'
  );
  return {
    objectiveAchieved: Boolean(dialed.participantId),
    summary: `Connected ${params.targetName} in ${roomName} (${dialed.participantId})`,
    roomName,
    participantId: dialed.participantId,
  };
}

/** Disconnect a losing swarm leg via LiveKit RoomServiceClient.removeParticipant. */
export async function cancelSwarmSipLeg(
  roomName: string,
  participantIdentity: string,
  removeFn?: (room: string, identity: string) => Promise<void>
): Promise<boolean> {
  try {
    if (removeFn) {
      await removeFn(roomName, participantIdentity);
      return true;
    }
    const sdk = await import('livekit-server-sdk').catch(() => null);
    const { LIVEKIT_URL: u, LIVEKIT_API_KEY: k, LIVEKIT_API_SECRET: s } = process.env;
    if (!sdk?.RoomServiceClient || !u || !k || !s) return false;
    const rs = new sdk.RoomServiceClient(u, k, s);
    await rs.removeParticipant(roomName, participantIdentity);
    return true;
  } catch (error) {
    log.warn({ roomName, participantIdentity, error: String(error) }, 'swarm leg teardown failed');
    return false;
  }
}

export interface WarmTransferBridgeDeps {
  readonly sendRoomNotice: (
    roomName: string,
    payload: Uint8Array,
    opts: { readonly destinationIdentities: readonly string[] }
  ) => Promise<void>;
  readonly moveParticipant?: (fromRoom: string, identity: string, toRoom: string) => Promise<void>;
  readonly env?: Env;
}

/**
 * Bridge a verified representative into the owner's live room and notify the owner over
 * LiveKit reliable data channel. Fails closed cleanly when `CHIEF_OF_STAFF_LIVE_SIP=off`.
 */
export async function bridgeWarmTransferLive(
  params: {
    readonly roomName: string;
    readonly sourceRoomName?: string;
    readonly ownerIdentity: string;
    readonly repIdentity: string;
    readonly repLabel: string;
    readonly contextSummary: string;
  },
  deps: WarmTransferBridgeDeps
): Promise<{ readonly bridged: boolean; readonly reason?: string }> {
  const env = deps.env ?? process.env;
  if (!chiefOfStaffLiveSipOn(env)) {
    return { bridged: false, reason: 'chief_of_staff_live_sip_off' };
  }
  if (params.sourceRoomName && params.sourceRoomName !== params.roomName) {
    if (deps.moveParticipant) {
      await deps.moveParticipant(params.sourceRoomName, params.repIdentity, params.roomName);
    } else {
      const sdk = await import('livekit-server-sdk').catch(() => null);
      const { LIVEKIT_URL: u, LIVEKIT_API_KEY: k, LIVEKIT_API_SECRET: s } = env;
      if (!sdk?.RoomServiceClient || !u || !k || !s) {
        return { bridged: false, reason: 'livekit_room_service_unavailable' };
      }
      const rs = new sdk.RoomServiceClient(u, k, s) as {
        moveParticipant?: (from: string, id: string, to: string) => Promise<void>;
      };
      if (typeof rs.moveParticipant !== 'function') {
        return { bridged: false, reason: 'move_participant_unsupported' };
      }
      await rs.moveParticipant(params.sourceRoomName, params.repIdentity, params.roomName);
    }
  }
  const notice = new TextEncoder().encode(
    JSON.stringify({
      type: 'warm_transfer_connected',
      repIdentity: params.repIdentity,
      repLabel: params.repLabel,
      contextSummary: params.contextSummary,
      ts: Date.now(),
    })
  );
  await deps.sendRoomNotice(params.roomName, notice, {
    destinationIdentities: [params.ownerIdentity],
  });
  log.info(
    { roomName: params.roomName, repIdentity: params.repIdentity },
    'CHIEF_OF_STAFF_WARM_TRANSFER_BRIDGED'
  );
  return { bridged: true };
}
