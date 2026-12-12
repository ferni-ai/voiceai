/**
 * LiveKit SIP 3-Way Warm Conference Patch-In Manager.
 *
 * Bridges the account owner into an active outbound LiveKit room once a live
 * human representative answers. Every external SIP dial is routed through
 * `UnifiedActionGate` (`T2_EXTERNAL_COMM_OR_WRITE`, `outbound_call`) and an
 * injected LiveKit SIP port — zero raw send bypasses and zero PII in logs.
 *
 * Strictly gated behind `THREE_WAY_WARM_PATCH` (off by default).
 *
 * @module services/outreach/conference-call-manager
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  getUnifiedActionGate,
  hashPrefix,
  type ActionReasonCode,
  type ActionSafetyState,
  type ConfirmationToken,
  type UnifiedActionGate,
} from '../actions/index.js';
import { createLiveKitSipConferencePort, type LiveKitSipConferencePort } from './delivery/index.js';

const log = createLogger({ module: 'outreach-conference-manager' });

export { createLiveKitSipConferencePort };

type ConferencePatchState =
  'callee_only' | 'rep_ready' | 'owner_patching' | 'bridged_three_way' | 'agent_dropped' | 'ended';

interface WarmPatchInRequest {
  readonly callId: string;
  readonly roomName: string;
  readonly ownerUserId: string;
  readonly ownerPhoneNumber: string;
  readonly sipTrunkId: string;
  readonly repDetected: boolean;
  readonly briefingSummary: string;
  readonly safety: ActionSafetyState;
  readonly confirmationToken?: ConfirmationToken;
  readonly dropAgentAfterBridge?: boolean;
  readonly agentIdentity?: string;
  readonly idempotencyKey?: string;
}

interface WarmPatchInResult {
  readonly ok: boolean;
  readonly status: 'bridged' | 'needs_confirmation' | 'blocked' | 'flag_off' | 'rep_not_ready';
  readonly state: ConferencePatchState;
  readonly reasonCode: ActionReasonCode | 'FLAG_DISABLED' | 'REP_NOT_READY';
  readonly actionId?: string;
  readonly actionHash?: string;
  readonly expiresAt?: number;
  readonly ownerParticipantId?: string;
  readonly agentDropped?: boolean;
}

interface ConferenceSessionRecord {
  readonly callId: string;
  readonly roomName: string;
  state: ConferencePatchState;
  ownerParticipantId?: string;
}

export function isThreeWayWarmPatchEnabled(env?: Env): boolean {
  return flagOn('THREE_WAY_WARM_PATCH', env);
}

const MAX_WHISPER_CHARS = 220;

function sanitizeWhisperBriefing(summary: string): string {
  const collapsed = summary.replace(/[\r\n\t]+/g, ' ').trim();
  return collapsed.length > MAX_WHISPER_CHARS
    ? `${collapsed.slice(0, MAX_WHISPER_CHARS - 3)}...`
    : collapsed;
}

export class WarmConferenceCallManager {
  private readonly sipPort: LiveKitSipConferencePort;
  private readonly gate: UnifiedActionGate;
  private readonly env?: Env;
  private readonly sessions = new Map<string, ConferenceSessionRecord>();

  constructor(deps: {
    readonly sipPort: LiveKitSipConferencePort;
    readonly gate?: UnifiedActionGate;
    readonly env?: Env;
  }) {
    this.sipPort = deps.sipPort;
    this.gate = deps.gate ?? getUnifiedActionGate();
    this.env = deps.env;
  }

  getConferenceState(callId: string): ConferencePatchState {
    return this.sessions.get(callId)?.state ?? 'callee_only';
  }

  markRepReady(callId: string, roomName: string): void {
    const existing = this.sessions.get(callId);
    if (existing) existing.state = 'rep_ready';
    else this.sessions.set(callId, { callId, roomName, state: 'rep_ready' });
    log.info({ callId, roomName, state: 'rep_ready' }, 'Live human rep ready for 3-way patch-in');
  }

  async requestWarmPatchIn(request: WarmPatchInRequest): Promise<WarmPatchInResult> {
    if (!isThreeWayWarmPatchEnabled(this.env)) {
      return {
        ok: false,
        status: 'flag_off',
        state: this.getConferenceState(request.callId),
        reasonCode: 'FLAG_DISABLED',
      };
    }

    if (!request.repDetected) {
      log.info(
        { callId: request.callId, roomName: request.roomName, reasonCode: 'REP_NOT_READY' },
        'Warm patch-in deferred until live human rep answers'
      );
      return {
        ok: false,
        status: 'rep_not_ready',
        state: this.getConferenceState(request.callId),
        reasonCode: 'REP_NOT_READY',
      };
    }

    const actionReq = {
      userId: request.ownerUserId,
      kind: 'warm_conference_patch_in',
      channel: 'outbound_call' as const,
      requestedTier: 'T2_EXTERNAL_COMM_OR_WRITE' as const,
      payload: {
        callId: request.callId,
        roomName: request.roomName,
        sipTrunkId: request.sipTrunkId,
        ownerLeg: true,
      },
      safety: request.safety,
      idempotencyKey: request.idempotencyKey ?? `patch_${request.callId}_${request.roomName}`,
    };

    if (!request.confirmationToken) {
      const proposal = this.gate.propose(actionReq);
      log.info(
        {
          callId: request.callId,
          roomName: request.roomName,
          actionId: proposal.actionId,
          decision: proposal.decision,
          reasonCode: proposal.reasonCode,
          hashPrefix: hashPrefix(proposal.actionHash),
        },
        'Warm patch-in evaluated by ActionGate'
      );
      return {
        ok: false,
        status: proposal.decision === 'needs_confirmation' ? 'needs_confirmation' : 'blocked',
        state: this.getConferenceState(request.callId),
        reasonCode: proposal.reasonCode,
        actionId: proposal.actionId,
        actionHash: proposal.actionHash,
        expiresAt: proposal.expiresAt,
      };
    }

    const ownerIdentity = `owner_patch_${request.callId}`;
    const record: ConferenceSessionRecord = this.sessions.get(request.callId) ?? {
      callId: request.callId,
      roomName: request.roomName,
      state: 'owner_patching',
    };
    record.state = 'owner_patching';
    this.sessions.set(request.callId, record);

    const execution = await this.gate.authorizeAndExecute(
      actionReq,
      request.confirmationToken,
      async () => {
        const participant = await this.sipPort.addSipParticipant({
          roomName: request.roomName,
          sipTrunkId: request.sipTrunkId,
          destinationNumber: request.ownerPhoneNumber,
          participantIdentity: ownerIdentity,
          participantName: 'Account Owner',
        });
        if (this.sipPort.speakBriefingWhisper) {
          await this.sipPort.speakBriefingWhisper(
            request.roomName,
            ownerIdentity,
            sanitizeWhisperBriefing(request.briefingSummary)
          );
        }
        let agentDropped = false;
        if (
          request.dropAgentAfterBridge &&
          request.agentIdentity &&
          this.sipPort.removeAgentFromRoom
        ) {
          await this.sipPort.removeAgentFromRoom(request.roomName, request.agentIdentity);
          agentDropped = true;
        }
        return { participantId: participant.participantId, agentDropped };
      }
    );

    if (!execution.ok || !execution.value) {
      record.state = 'rep_ready';
      log.warn(
        {
          callId: request.callId,
          roomName: request.roomName,
          actionId: execution.actionId,
          reasonCode: execution.reasonCode,
          hashPrefix: hashPrefix(execution.actionHash),
        },
        'Warm patch-in blocked by ActionGate'
      );
      return {
        ok: false,
        status: execution.decision === 'needs_confirmation' ? 'needs_confirmation' : 'blocked',
        state: record.state,
        reasonCode: execution.reasonCode,
        actionId: execution.actionId,
        actionHash: execution.actionHash,
      };
    }

    record.ownerParticipantId = execution.value.participantId;
    record.state = execution.value.agentDropped ? 'agent_dropped' : 'bridged_three_way';
    log.info(
      {
        callId: request.callId,
        roomName: request.roomName,
        actionId: execution.actionId,
        state: record.state,
        agentDropped: execution.value.agentDropped,
        hashPrefix: hashPrefix(execution.actionHash),
      },
      '3-way warm conference patch-in completed'
    );
    return {
      ok: true,
      status: 'bridged',
      state: record.state,
      reasonCode: execution.reasonCode,
      actionId: execution.actionId,
      actionHash: execution.actionHash,
      ownerParticipantId: execution.value.participantId,
      agentDropped: execution.value.agentDropped,
    };
  }

  forgetConference(callId: string): void {
    this.sessions.delete(callId);
  }
}
