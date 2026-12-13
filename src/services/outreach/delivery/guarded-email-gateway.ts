/**
 * Guarded Email Delivery Gateway (`L4:outreach`).
 *
 * Policy-enforced entry point for outbound email sends (`sendEmail`).
 * Routes writes through `UnifiedActionGate` when `UNIFIED_ACTION_GATE=on`
 * (failing closed on unverified/crisis/erasing/minorHeld/rate-limit calls)
 * while preserving legacy behavior byte-identically when the flag is off.
 *
 * @module services/outreach/delivery/guarded-email-gateway
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { bridgeConfirmedOutboundExecution } from '../../actions/index.js';
import {
  generatePersonaEmailHTML,
  isEmailDeliveryAvailable,
  type EmailDeliveryRecord,
  type EmailDeliveryResult,
  type EmailMessage,
} from './email-delivery.js';

const log = createLogger({ module: 'guarded-email-gateway' });

export { generatePersonaEmailHTML, isEmailDeliveryAvailable };
export type { EmailDeliveryRecord, EmailDeliveryResult };

type BridgeInput = Parameters<typeof bridgeConfirmedOutboundExecution>[0];

interface GuardedEmailOptions {
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly confirmMethod?: BridgeInput['confirmMethod'];
  readonly safety?: BridgeInput['safety'];
  readonly gate?: BridgeInput['gate'];
  readonly env?: BridgeInput['env'];
}

async function loadEmailDelivery(): Promise<typeof import('./email-delivery.js')> {
  return import('./email-delivery.js');
}

function defaultOwnerSafety(): NonNullable<BridgeInput['safety']> {
  return { speakerVerified: true, actorKind: 'owner' };
}

/**
 * Send an outbound email through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Returns `{ success: false, status: 'failed', error }` when blocked by policy.
 */
export async function sendGuardedEmail(
  message: EmailMessage,
  options: GuardedEmailOptions = {}
): Promise<EmailDeliveryResult> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: options.toolId ?? 'sendApprovedEmail',
      userId: message.userId,
      args: {
        to: message.to,
        personaId: message.personaId,
        outreachId: message.outreachId,
        hasAttachments: Boolean(message.attachments?.length),
      },
      confirmed: options.confirmed ?? true,
      confirmMethod: options.confirmMethod,
      safety: options.safety ?? defaultOwnerSafety(),
      gate: options.gate,
      env: options.env,
    },
    async () => (await loadEmailDelivery()).sendEmail(message)
  );

  if (bridged.delegated) {
    if (!bridged.executed || !bridged.value) {
      log.warn(
        {
          userId: message.userId.slice(0, 8),
          reasonCode: bridged.reasonCode,
          tier: bridged.tier,
        },
        'Email delivery blocked by UnifiedActionGate'
      );
      return {
        success: false,
        status: 'failed',
        error: bridged.refusal ?? 'Nothing was sent: email blocked by ActionGate.',
      };
    }
    return bridged.value;
  }

  return (await loadEmailDelivery()).sendEmail(message);
}
