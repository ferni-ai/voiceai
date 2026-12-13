/**
 * Guarded SIP Dial Gateway (`L4:outreach`).
 *
 * Single policy-enforced entry point for outbound SIP calls (`createSipParticipant`)
 * and SIP webhook status routing (`handleCallStatus`, `handleMachineDetection`).
 * Routes dials through `UnifiedActionGate` when `UNIFIED_ACTION_GATE=on` while
 * preserving legacy behavior byte-identically when the flag is off.
 *
 * @module services/outreach/guarded-sip-gateway
 */

import type { SipClient } from 'livekit-server-sdk';
import { createLogger } from '../../utils/safe-logger.js';
import { bridgeConfirmedOutboundExecution } from '../actions/index.js';
import { handleCallStatus, handleMachineDetection } from './sip-bridge.js';

const log = createLogger({ module: 'guarded-sip-gateway' });

export { handleCallStatus, handleMachineDetection };

type BridgeInput = Parameters<typeof bridgeConfirmedOutboundExecution>[0];
type SipDialOptions = Parameters<SipClient['createSipParticipant']>[3];
type SipParticipantResult = Awaited<ReturnType<SipClient['createSipParticipant']>>;

interface GuardedSipGateOptions {
  readonly userId: string;
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly confirmMethod?: BridgeInput['confirmMethod'];
  readonly safety?: BridgeInput['safety'];
  readonly gate?: BridgeInput['gate'];
  readonly env?: BridgeInput['env'];
}

function defaultOwnerSafety(): NonNullable<BridgeInput['safety']> {
  return { speakerVerified: true, actorKind: 'owner' };
}

/**
 * Dial an outbound SIP participant through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Throws a refusal error when blocked by policy.
 */
export async function dialGuardedSipParticipant(
  sipClient: Pick<SipClient, 'createSipParticipant'>,
  sipTrunkId: string,
  phone: string,
  roomName: string,
  dialOptions: SipDialOptions,
  gateOptions: GuardedSipGateOptions
): Promise<SipParticipantResult> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: gateOptions.toolId ?? 'callOnBehalf',
      userId: gateOptions.userId,
      args: {
        roomName,
        participantIdentity: dialOptions?.participantIdentity,
        hasPhone: Boolean(phone),
      },
      confirmed: gateOptions.confirmed ?? true,
      confirmMethod: gateOptions.confirmMethod,
      safety: gateOptions.safety ?? defaultOwnerSafety(),
      gate: gateOptions.gate,
      env: gateOptions.env,
    },
    async () => sipClient.createSipParticipant(sipTrunkId, phone, roomName, dialOptions)
  );

  if (bridged.delegated) {
    if (!bridged.executed || !bridged.value) {
      log.warn(
        {
          userId: gateOptions.userId.slice(0, 8),
          reasonCode: bridged.reasonCode,
          tier: bridged.tier,
        },
        'SIP dial blocked by UnifiedActionGate'
      );
      throw new Error(bridged.refusal ?? 'Nothing was placed: call blocked by ActionGate.');
    }
    return bridged.value;
  }

  return sipClient.createSipParticipant(sipTrunkId, phone, roomName, dialOptions);
}
