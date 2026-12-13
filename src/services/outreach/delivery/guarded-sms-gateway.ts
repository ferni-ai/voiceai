/**
 * Guarded SMS Delivery Gateway (`L4:outreach`).
 *
 * Single policy-enforced entry point for outbound SMS sends (`sendSMS`).
 * Routes writes through `UnifiedActionGate` when `UNIFIED_ACTION_GATE=on`
 * while preserving legacy behavior byte-identically when the flag is off.
 *
 * @module services/outreach/delivery/guarded-sms-gateway
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { bridgeConfirmedOutboundExecution } from '../../actions/index.js';
import {
  handleSMSStatus,
  type DeliveryRecord,
  type SMSDeliveryResult,
  type SMSMessage,
} from './sms-delivery.js';

const log = createLogger({ module: 'guarded-sms-gateway' });

export { handleSMSStatus };
export type { DeliveryRecord, SMSDeliveryResult };

type BridgeInput = Parameters<typeof bridgeConfirmedOutboundExecution>[0];

interface GuardedSMSOptions {
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly confirmMethod?: BridgeInput['confirmMethod'];
  readonly safety?: BridgeInput['safety'];
  readonly gate?: BridgeInput['gate'];
  readonly env?: BridgeInput['env'];
}

async function loadSMSDelivery(): Promise<typeof import('./sms-delivery.js')> {
  return import('./sms-delivery.js');
}

function defaultOwnerSafety(): NonNullable<BridgeInput['safety']> {
  return { speakerVerified: true, actorKind: 'owner' };
}

/**
 * Send an outbound SMS through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Returns `{ success: false, status: 'failed', error }` when blocked by policy.
 */
export async function sendGuardedSMS(
  message: SMSMessage,
  options: GuardedSMSOptions = {}
): Promise<SMSDeliveryResult> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: options.toolId ?? 'sendTextMessage',
      userId: message.userId,
      args: {
        to: message.to,
        personaId: message.personaId,
        outreachId: message.outreachId,
        hasMedia: Boolean(message.mediaUrl),
      },
      confirmed: options.confirmed ?? true,
      confirmMethod: options.confirmMethod,
      safety: options.safety ?? defaultOwnerSafety(),
      gate: options.gate,
      env: options.env,
    },
    async () => (await loadSMSDelivery()).sendSMS(message)
  );

  if (bridged.delegated) {
    if (!bridged.executed || !bridged.value) {
      log.warn(
        { userId: message.userId.slice(0, 8), reasonCode: bridged.reasonCode, tier: bridged.tier },
        'SMS delivery blocked by UnifiedActionGate'
      );
      return {
        success: false,
        status: 'failed',
        error: bridged.refusal ?? 'Nothing was sent: SMS blocked by ActionGate.',
      };
    }
    return bridged.value;
  }

  return (await loadSMSDelivery()).sendSMS(message);
}
