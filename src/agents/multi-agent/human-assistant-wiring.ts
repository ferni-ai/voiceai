/**
 * Human-assistant & living-voice live-call wiring (`LIVE_ASSISTANT_UPDATES`,
 * `VOICEPRINT_ROOM_ATTRIBUTION`, `GROUP_CALL`, `IVR_HOLD_ASSISTANT`, `MID_CALL_WHISPERS`,
 * `HUMAN_TURN_RHYTHM`, `ACOUSTIC_SCENE_MIRROR`, `LIVE_VISION_CONTEXT`, `COMMITMENT_VERIFIER`,
 * `PRE_RING_CONTEXT_PREFETCH`, `SPECULATIVE_PREWARM_ACTUATOR`, `PARALLEL_CALL_SWARM`,
 * `WARM_TRANSFER_WHISPER`).
 *
 * Extracted from `live-call-behaviors.ts` so `installLiveCallBehaviors` stays concise and
 * L4 outreach wiring never creates an upward `tools -> services/outreach` import.
 *
 * @module agents/multi-agent/human-assistant-wiring
 */

// eslint-disable-next-line no-restricted-imports -- L4 orchestration wiring to L4 outreach delivery
import { dialGatedSipParticipant } from '../../services/outreach/delivery/index.js';
// eslint-disable-next-line no-restricted-imports -- L4 orchestration wiring to L4 outreach swarm
import { runParallelCallSwarm } from '../../services/outreach/parallel-call-swarm.js';
import {
  liveRoomFor,
  registerChiefOfStaffPort,
  registerGroupCallDialer,
} from '../../tools/registry/index.js';
import { installAcousticSceneMirror } from './acoustic-scene-mirror.js';
import {
  bridgeWarmTransferLive,
  cancelSwarmSipLeg,
  dialSwarmSipLeg,
} from './chief-of-staff-sip-bridge.js';
import { installCommitmentVerifier } from './commitment-verifier.js';
import { clearLivingDspState, setSessionSpatialPose } from './duplex-living-dsp.js';
import { recordSessionAssistantUpdate } from './frontier-voice-runtime.js';
import {
  attachFrontierV5FrameHub,
  commitSessionProsodyTurn,
  getSessionRustTurnState,
} from './frontier-v5-frame-hub.js';
import { installHybridNativeAudioPlane } from './hybrid-native-audio-plane.js';
import { installIvrHoldAssistant } from './ivr-hold-assistant.js';
import { installLiveAssistantUpdates } from './live-assistant-updates.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { installLiveVisionContext } from './live-vision-context.js';
import { installLivingVoiceRhythm } from './living-voice-rhythm.js';
import { installMidCallWhispers } from './mid-call-whispers.js';
import { installPreRingPrefetch } from './pre-ring-prefetch.js';
import { installPreemptiveSubsecondBridge } from './preemptive-subsecond-bridge.js';
import { installRoomVoiceprintTracker } from './room-voiceprint-tracker.js';
import { installSpeculativeTurnActuator } from './speculative-turn-actuator.js';
import { focusedPersonaForYaw } from './spatial-roundtable-audio.js';
import {
  clearWarmTransfer,
  getActiveWarmTransfer,
  runWarmTransferWhisper,
  sendOwnerPrivateWhisper,
} from './warm-transfer-whisper.js';

async function sendPrivateRoomData(
  roomName: string,
  payload: Uint8Array,
  opts: { readonly destinationIdentities: readonly string[] }
): Promise<void> {
  const sdk = await import('livekit-server-sdk').catch(() => null);
  const { LIVEKIT_URL: u, LIVEKIT_API_KEY: k, LIVEKIT_API_SECRET: s } = process.env;
  if (!sdk?.RoomServiceClient || !u || !k || !s) return;
  const rs = new sdk.RoomServiceClient(u, k, s);
  await rs.sendData(roomName, payload, sdk.DataPacket_Kind.RELIABLE, {
    destinationIdentities: [...opts.destinationIdentities],
  });
}

let portsInstalled = false;

async function executeLiveSwarm(params: {
  readonly sessionId?: string;
  readonly userId: string;
  readonly objective: string;
  readonly targets: ReadonlyArray<{
    readonly name: string;
    readonly phone: string;
    readonly notes?: string;
  }>;
}): Promise<{
  readonly status: 'disabled' | 'empty' | 'won' | 'all_failed';
  readonly winnerName?: string;
  readonly summary: string;
  readonly cancelledCount: number;
}> {
  const swarmId = `swarm_${Date.now().toString(36)}`;
  const dialedLegs = new Map<string, { roomName: string; identity: string }>();
  const result = await runParallelCallSwarm(
    {
      swarmId,
      userId: params.userId,
      objective: params.objective,
      targets: params.targets.map((t, i) => ({
        id: `leg_${i + 1}`,
        name: t.name,
        phone: t.phone,
        notes: t.notes,
      })),
      onWinner: (w) => {
        if (params.sessionId) {
          recordSessionAssistantUpdate(
            params.sessionId,
            `Call swarm won with ${w.target.name}: ${w.summary}`
          );
        }
      },
    },
    {
      dialLeg: async (target) => {
        const out = await dialSwarmSipLeg(
          {
            swarmId,
            legId: target.id,
            userId: params.userId,
            targetName: target.name,
            phone: target.phone,
            objective: params.objective,
          },
          { dialGatedSip: dialGatedSipParticipant }
        );
        if (out.roomName && out.participantId) {
          dialedLegs.set(target.id, { roomName: out.roomName, identity: `sip_${target.id}` });
        }
        return { objectiveAchieved: out.objectiveAchieved, summary: out.summary };
      },
      cancelLeg: async (target) => {
        const leg = dialedLegs.get(target.id);
        if (leg) await cancelSwarmSipLeg(leg.roomName, leg.identity);
      },
    }
  );
  return {
    status: result.status,
    winnerName: result.winner?.target.name,
    summary: result.winner?.summary ?? 'No leg completed yet.',
    cancelledCount: result.cancelledCount,
  };
}

/** Install the L4 gated SIP dialer and Chief-of-Staff ports once per process. */
function installGroupCallDialerPort(): void {
  if (portsInstalled) return;
  portsInstalled = true;
  registerGroupCallDialer(async (req) => dialGatedSipParticipant(req));
  registerChiefOfStaffPort({
    runSwarm: executeLiveSwarm,
    warmTransfer: async ({ sessionId, userId, ownerName, repLabel, contextSummary }) => {
      if (!sessionId) return { transferred: false, reason: 'no_active_session' };
      const roomName = liveRoomFor(sessionId)?.name ?? sessionId;
      const repIdentity = `sip_rep_${repLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      return runWarmTransferWhisper({
        sessionId,
        roomName,
        ownerIdentity: userId,
        ownerName,
        repIdentity,
        repLabel,
        contextSummary,
        bridgeOwner: async () =>
          bridgeWarmTransferLive(
            { roomName, ownerIdentity: userId, repIdentity, repLabel, contextSummary },
            { sendRoomNotice: sendPrivateRoomData }
          ),
      });
    },
    whisperOwner: async ({ sessionId, whisperText }) => {
      if (!sessionId) return { delivered: false, reason: 'no_active_session' };
      if (!getActiveWarmTransfer(sessionId)) {
        return { delivered: false, reason: 'no_active_warm_transfer' };
      }
      const res = await sendOwnerPrivateWhisper({
        sessionId,
        whisperText,
        sender: { sendData: sendPrivateRoomData },
      });
      return { delivered: res.delivered, reason: res.reason };
    },
  });
}

/** Attach all human-assistant and living-voice behaviors to a live call. */
export function installHumanAssistantBehaviors(input: LiveCallBehaviorsInput): void {
  installGroupCallDialerPort();
  installLiveAssistantUpdates(input);
  installIvrHoldAssistant(input);
  installMidCallWhispers(input);
  installLivingVoiceRhythm(input);
  installLiveVisionContext(input);
  installCommitmentVerifier(input);
  installPreRingPrefetch(input);
  installSpeculativeTurnActuator(input);
  const sessionPersonaId = (input.session.userData as { personaId?: string } | undefined)
    ?.personaId;
  const activePersona = sessionPersonaId ?? 'ferni';
  setSessionSpatialPose(input.sessionId, activePersona, 0);
  const onSpatialPose = (payload: Uint8Array): void => {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(payload)) as {
        type?: unknown;
        headYawDeg?: unknown;
        personas?: unknown;
      };
      if (parsed.type !== 'spatial_pose' || typeof parsed.headYawDeg !== 'number') return;
      const roster = Array.isArray(parsed.personas)
        ? parsed.personas.filter((p): p is string => typeof p === 'string')
        : [activePersona];
      const focused = focusedPersonaForYaw(parsed.headYawDeg, roster) ?? activePersona;
      setSessionSpatialPose(input.sessionId, focused, parsed.headYawDeg);
    } catch {
      // Ignore non-JSON or unrelated room packets
    }
  };
  const liveRoom = liveRoomFor(input.sessionId) as
    | {
        on?: (ev: string, fn: (payload: Uint8Array) => void) => void;
        off?: (ev: string, fn: (payload: Uint8Array) => void) => void;
      }
    | undefined;
  liveRoom?.on?.('dataReceived', onSpatialPose);
  input.cleanupFunctions.push(() => liveRoom?.off?.('dataReceived', onSpatialPose));
  const detachV5Hub = attachFrontierV5FrameHub({
    session: input.session,
    sessionId: input.sessionId,
    personaId: activePersona,
  });
  input.cleanupFunctions.push(detachV5Hub);
  const detachSubsecond = installPreemptiveSubsecondBridge(input, () =>
    getSessionRustTurnState(input.session)
  );
  if (detachSubsecond) input.cleanupFunctions.push(detachSubsecond);
  const detachHybrid = installHybridNativeAudioPlane(input);
  if (detachHybrid) input.cleanupFunctions.push(detachHybrid);
  const onFinalProsody = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (rec?.isFinal === true && typeof rec.transcript === 'string') {
      commitSessionProsodyTurn(input.session, rec.transcript);
    }
  };
  input.sessionWithEvents.on?.('user_input_transcribed', onFinalProsody);
  input.sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onFinalProsody });
  const detachScene = installAcousticSceneMirror(input.session, input.sessionId);
  if (detachScene) input.cleanupFunctions.push(detachScene);
  const detachVoiceprint = installRoomVoiceprintTracker(
    input.session,
    input.sessionId,
    input.userId
  );
  if (detachVoiceprint) input.cleanupFunctions.push(detachVoiceprint);
  input.cleanupFunctions.push(() => {
    clearLivingDspState(input.sessionId);
    clearWarmTransfer(input.sessionId);
  });
}
