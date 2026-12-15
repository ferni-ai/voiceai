/**
 * Ports bridging the `group-conversation` tool domain (`rememberVoiceprint`,
 * `inviteParticipant`) to the live session's voiceprint tracker and L4 SIP dialer
 * without introducing `tools -> agents` or `tools -> services/outreach` layer violations.
 *
 * @module tools/registry/voiceprint-port
 */

export interface VoiceprintEnrollParams {
  readonly name: string;
  readonly relationship?: string;
  readonly isOwner?: boolean;
}

export interface VoiceprintEnrollResult {
  readonly enrolled: boolean;
  readonly method?: string;
  readonly reason?: string;
}

export type RoomVoiceprintEnroller = (
  params: VoiceprintEnrollParams
) => Promise<VoiceprintEnrollResult>;

export interface GroupCallDialRequest {
  readonly livekitUrl: string;
  readonly livekitApiKey: string;
  readonly livekitApiSecret: string;
  readonly trunkId: string;
  readonly phone: string;
  readonly roomName: string;
  readonly userId: string;
  readonly options: {
    readonly participantIdentity: string;
    readonly participantName: string;
    readonly playDialtone: boolean;
    readonly ringingTimeout: number;
  };
}

export interface GroupCallDialResult {
  readonly participantId?: string;
}

export type GroupCallDialer = (req: GroupCallDialRequest) => Promise<GroupCallDialResult>;

const enrollersBySessionId = new Map<string, RoomVoiceprintEnroller>();
let activeGroupCallDialer: GroupCallDialer | null = null;

/** Register the live session's voiceprint enroller. Returns an unregister callback. */
export function registerRoomVoiceprintEnroller(
  sessionId: string,
  enroller: RoomVoiceprintEnroller
): () => void {
  enrollersBySessionId.set(sessionId, enroller);
  return () => {
    if (enrollersBySessionId.get(sessionId) === enroller) {
      enrollersBySessionId.delete(sessionId);
    }
  };
}

/** Enroll a speaker's voiceprint from the live call's recent audio buffer, if active. */
export async function enrollRoomVoiceprintForSession(
  sessionId: string | undefined,
  params: VoiceprintEnrollParams
): Promise<VoiceprintEnrollResult> {
  if (!sessionId) return { enrolled: false, reason: 'no_active_session' };
  const enroller = enrollersBySessionId.get(sessionId);
  if (!enroller) return { enrolled: false, reason: 'voiceprint_tracking_inactive' };
  return enroller(params);
}

/** Register the L4 gated SIP dialer for `inviteParticipant`. */
export function registerGroupCallDialer(dialer: GroupCallDialer): void {
  activeGroupCallDialer = dialer;
}

/** Invoke the registered gated SIP dialer to bridge a phone guest into an active room. */
export async function dialGroupCallGuest(req: GroupCallDialRequest): Promise<GroupCallDialResult> {
  if (!activeGroupCallDialer) {
    throw new Error('Group call SIP dialer not registered');
  }
  return activeGroupCallDialer(req);
}
