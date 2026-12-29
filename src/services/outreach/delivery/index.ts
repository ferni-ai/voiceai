/**
 * Delivery Services Index
 *
 * Centralized exports for all delivery services
 */

// SMS Delivery
export {
  smsDelivery,
  initializeSMSDelivery,
  isSMSDeliveryAvailable,
  sendSMS,
  sendSMSWithRetry,
  sendBulkSMS,
  handleSMSStatus,
  formatSMSMessage,
  shortenLinks,
  type SMSDeliveryConfig,
  type SMSMessage,
  type SMSDeliveryResult,
} from './sms-delivery.js';

// Email Delivery
export {
  emailDelivery,
  isEmailDeliveryAvailable,
  sendEmail,
  sendEmailWithRetry,
  generatePersonaEmailHTML,
  generatePlainText,
  type EmailMessage,
  type EmailDeliveryResult,
  type EmailAttachment,
} from './email-delivery.js';

// Push Notifications
export {
  pushNotifications,
  initializePushNotifications,
  isPushNotificationsAvailable,
  sendPushNotification,
  sendBulkPushNotifications,
  generatePersonaNotification,
  handlePushInteraction,
  type PushNotificationConfig,
  type PushNotification,
  type PushAction,
  type PushDeliveryResult,
  type PushDeliveryRecord,
} from './push-notifications.js';

// Delivery Tracker
export {
  deliveryTracker,
  queueDelivery,
  startQueueProcessor,
  stopQueueProcessor,
  updateDeliveryStatus,
  markResponded,
  getDeliveryRecord,
  getUserDeliveries,
  getOutreachDeliveries,
  getQueueItems,
  cancelQueuedDelivery,
  calculateDeliveryStats,
  shutdownDeliveryTracker,
  type DeliveryChannel,
  type DeliveryStatus,
  type UnifiedDeliveryRecord,
  type DeliveryQueueItem,
  type DeliveryStats,
} from './delivery-tracker.js';

// UNIFIED INITIALIZATION
import { initializeSMSDelivery, type SMSDeliveryConfig } from './sms-delivery.js';
import { initializePushNotifications, type PushNotificationConfig } from './push-notifications.js';
import { startQueueProcessor, stopQueueProcessor } from './delivery-tracker.js';
import { getLogger } from '../../../utils/safe-logger.js';

const log = getLogger().child({ module: 'delivery' });

export interface DeliveryConfig {
  sms?: SMSDeliveryConfig;
  push?: PushNotificationConfig;
  queueProcessorIntervalMs?: number;
}

let initialized = false;

export function initializeDeliveryServices(config: DeliveryConfig): void {
  if (initialized) return void log.warn('Delivery services already initialized');
  log.info('🚀 Initializing delivery services');
  if (config.sms) {
    try {
      initializeSMSDelivery(config.sms);
    } catch (error) {
      log.warn({ error }, 'SMS delivery initialization failed');
    }
  }
  if (config.push) {
    try {
      initializePushNotifications(config.push);
    } catch (error) {
      log.warn({ error }, 'Push notification initialization failed');
    }
  }
  startQueueProcessor(config.queueProcessorIntervalMs || 5000);
  initialized = true;
  log.info('✅ Delivery services initialized');
}

// UNIFIED DELIVERY FUNCTION

import {
  sendSMS,
  isSMSDeliveryAvailable,
  type SMSMessage,
  type SMSDeliveryResult,
} from './sms-delivery.js';
import {
  sendEmail,
  isEmailDeliveryAvailable,
  type EmailMessage,
  type EmailDeliveryResult,
} from './email-delivery.js';
import { sendPushNotification, isPushNotificationsAvailable } from './push-notifications.js';
import { hasPushDevice } from './push-reach.js';
import { getFirestoreClient } from '../firestore-persistence.js';
import { sharedHeld } from '../minor-care-shared-hold.js';
import { heldSender } from '../checkin-replies.js';
import { isOwnVerifiedPhone } from '../user-reach.js';
import { bridgeConfirmedOutboundExecution, type ActionSafetyState } from '../../actions/index.js';
import type { Env } from '../../../config/env-flag.js';

/** MINOR_CARE_SHARED_HOLD: the account, or the number, is held by a call (in any process). */
const HELD = 'held (MINOR_CARE)';

export interface DeliverOutreachOptions {
  userId: string;
  channel: 'sms' | 'email' | 'push' | 'call';
  message: string;
  personaId?: string;
  subject?: string;
  outreachId?: string;
}

export interface DeliverOutreachResult {
  success: boolean;
  channel: string;
  messageId?: string;
  error?: string;
  /** No push device registered: nothing was tried, so there's no attempt to record. */
  unreachable?: true;
}

/**
 * Deliver an outreach message via the specified channel
 */
export async function deliverOutreach(
  options: DeliverOutreachOptions
): Promise<DeliverOutreachResult> {
  const { userId, channel, message, personaId, subject, outreachId } = options;
  const persona = personaId || 'ferni';
  const outreach = outreachId || `outreach-${Date.now()}`;
  if (await sharedHeld(userId)) return { success: false, channel, error: HELD };

  try {
    switch (channel) {
      case 'sms':
        if (!isSMSDeliveryAvailable()) {
          return { success: false, channel, error: 'SMS delivery not available' };
        }
        // Get user phone number from profile
        const phoneResult = await getUserPhoneNumber(userId);
        if (!phoneResult) {
          return { success: false, channel, error: 'User phone number not found' };
        }
        if (await heldSender(undefined, phoneResult))
          return { success: false, channel, error: HELD };
        const smsMessage: SMSMessage = {
          to: phoneResult,
          body: message,
          personaId: persona,
          userId,
          outreachId: outreach,
        };
        const smsResult = await sendSMS(smsMessage);
        return {
          success: smsResult.success,
          channel,
          messageId: smsResult.messageSid,
          error: smsResult.error,
        };

      case 'email':
        if (!isEmailDeliveryAvailable()) {
          return { success: false, channel, error: 'Email delivery not available' };
        }
        const emailAddr = await getUserEmail(userId);
        if (!emailAddr) {
          return { success: false, channel, error: 'User email not found' };
        }
        const sendResult = await sendEmail({
          to: emailAddr,
          subject: subject || 'A message from Ferni',
          body: message,
          personaId: persona,
          userId,
          outreachId: outreach,
        });
        return {
          success: sendResult.success,
          channel,
          messageId: sendResult.messageId,
          error: sendResult.error,
        };

      case 'push':
        if (!(await hasPushDevice(userId))) {
          return { success: false, channel, error: 'No push device registered', unreachable: true };
        }
        if (!isPushNotificationsAvailable()) {
          return { success: false, channel, error: 'Push notifications not available' };
        }
        const pushResults = await sendPushNotification({
          userId,
          title: personaId ? `From ${personaId}` : 'Ferni',
          body: message,
          personaId: persona,
          outreachId: outreach,
        });
        // sendPushNotification returns an array of results (one per token)
        const firstSuccess = pushResults.find((r) => r.success);
        return {
          success: pushResults.some((r) => r.success),
          channel,
          messageId: firstSuccess?.messageId,
          error: pushResults.every((r) => !r.success) ? 'All push notifications failed' : undefined,
        };

      case 'call':
        log.info({ userId, personaId: persona }, 'Initiating proactive voice call');
        try {
          try {
            const { sendVoipCoachingRing } = await import('../../voip-ring-push.js');
            const voipRing = await sendVoipCoachingRing(userId, { personaId: persona });
            if (voipRing.sent > 0) {
              return { success: true, channel };
            }
          } catch (voipErr) {
            log.warn({ userId, error: String(voipErr) }, 'VoIP ring failed; falling back to call');
          }
          const { makeConversationalCall, isConversationalCallingConfigured } =
            await import('../../voice/conversational-call-service.js');
          const callConfig = isConversationalCallingConfigured();
          if (!callConfig.configured) {
            log.warn({ missing: callConfig.missing }, 'Conversational calling not configured');
            return {
              success: false,
              channel,
              error: `Missing config: ${callConfig.missing.join(', ')}`,
            };
          }
          const userPhone = await getUserPhoneNumber(userId);
          const userName = await getUserName(userId);
          if (!userPhone) return { success: false, channel, error: 'User phone number not found' };
          if (await heldSender(undefined, userPhone))
            return { success: false, channel, error: HELD };
          const callResult = await makeConversationalCall({
            phone: userPhone,
            recipientName: userName || 'there',
            userId,
            personaId: persona,
            purpose: `Proactive check-in: ${message.slice(0, 100)}`,
            objective: 'Check in with the user based on ML prediction',
            greeting: message,
            callType: 'personal_call',
            context: { outreachId: outreach, mlDriven: true },
          });
          return {
            success: callResult.success,
            channel,
            messageId: callResult.callSid,
            error: callResult.error,
          };
        } catch (err) {
          log.error({ userId, error: String(err) }, 'Failed to initiate proactive call');
          return { success: false, channel, error: String(err) };
        }

      default:
        return { success: false, channel, error: `Unknown channel: ${channel}` };
    }
  } catch (error) {
    log.error({ userId, channel, error: String(error) }, 'Delivery failed');
    return { success: false, channel, error: String(error) };
  }
}

async function getUserProfileData(userId: string): Promise<Record<string, unknown> | null> {
  try {
    const db = getFirestoreClient();
    return db
      ? (((await db.collection('profiles').doc(userId).get()).data() as Record<string, unknown>) ??
          null)
      : null;
  } catch {
    return null;
  }
}
const getUserPhoneNumber = async (id: string) =>
  ((await getUserProfileData(id))?.phoneNumber as string) || null;
const getUserEmail = async (id: string) =>
  ((await getUserProfileData(id))?.email as string) || null;
const getUserName = async (id: string) => {
  const d = await getUserProfileData(id);
  return ((d?.displayName || d?.firstName || d?.name) as string) || null;
};

/**
 * Shutdown all delivery services
 */
export function shutdownDeliveryServices(): void {
  stopQueueProcessor();
  initialized = false;
  log.info('Delivery services shut down');
}

// ACTION-GATE WRAPPED OUTBOUND GATEWAYS (UNIFIED_ACTION_GATE=on)
interface OutboundGateContext {
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly safety?: ActionSafetyState;
  readonly env?: Env;
}

const DEFAULT_OWNER_SAFETY: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };

/** The gateway's own facts: its tool, whose it is, and the number a call dials (never the caller's). */
interface GatewayRun {
  readonly toolId: string;
  readonly userId: string;
  readonly destination?: string;
}

async function runGated<T>(
  run: GatewayRun,
  args: Readonly<Record<string, unknown>>,
  execute: () => Promise<T>,
  gate?: OutboundGateContext
): Promise<{ ok: true; value: T } | { ok: false; refusal: string }> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: gate?.toolId ?? run.toolId,
      userId: run.userId || 'system',
      args,
      confirmed: gate?.confirmed ?? true,
      safety: gate?.safety ?? DEFAULT_OWNER_SAFETY,
      env: gate?.env,
      destination: run.destination,
      ownNumber: isOwnVerifiedPhone,
    },
    execute
  );
  if (!bridged.delegated) return { ok: true, value: await execute() };
  if (bridged.executed) return { ok: true, value: bridged.value as T };
  return { ok: false, refusal: bridged.refusal ?? 'Blocked by ActionGate' };
}

/** Routes outbound email through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function sendGatedEmail(
  message: EmailMessage,
  gate?: OutboundGateContext
): Promise<EmailDeliveryResult> {
  const res = await runGated(
    { toolId: 'sendEmail', userId: message.userId || 'system' },
    { hasRecipient: Boolean(message.to), subjectLength: message.subject.length },
    async () => sendEmail(message),
    gate
  );
  return res.ok ? res.value : { success: false, error: res.refusal };
}

/** Routes outbound SMS through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function sendGatedSms(
  message: SMSMessage,
  gate?: OutboundGateContext
): Promise<SMSDeliveryResult> {
  const res = await runGated(
    { toolId: 'sendTextMessage', userId: message.userId || 'system' },
    { hasRecipient: Boolean(message.to), bodyLength: message.body.length },
    async () => sendSMS(message),
    gate
  );
  return res.ok ? res.value : { success: false, error: res.refusal };
}

import { getEmailSender } from '../../email-transport/index.js';
import type { EmailSendResult, OutgoingEmail } from '../../../types/email-sender.js';

export {
  endGatedTwilioCall,
  initiateGatedTwilioCall,
  sendGatedTwilioMessage,
} from '../../external-apis/twilio-sms.js';

/** Synchronous readiness/provider lookup for the app email transport. */
export const getAppEmailTransportInfo = (): { configured: boolean; provider: string } => {
  const s = getEmailSender();
  return { configured: s.isConfigured(), provider: s.provider };
};

/**
 * The one email that skips UnifiedActionGate: the fixed crisis reply to an email someone just
 * wrote us. The gate holds every send during a crisis or for a minor, and this is for them.
 */
export async function sendCrisisReplyEmail(email: OutgoingEmail): Promise<EmailSendResult> {
  return getEmailSender().send(email);
}

/** Routes raw email-transport sends through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function sendGatedAppEmail(
  email: OutgoingEmail,
  gate?: OutboundGateContext & { userId?: string }
): Promise<EmailSendResult> {
  const s = getEmailSender();
  const recipientCount = Array.isArray(email.to) ? email.to.length : email.to ? 1 : 0;
  const res = await runGated(
    { toolId: 'sendEmail', userId: gate?.userId || email.metadata?.userId || 'system' },
    { recipientCount, subjectLength: email.subject.length, kind: email.kind },
    async () => s.send(email),
    gate
  );
  return res.ok ? res.value : { ok: false, provider: s.provider, error: res.refusal };
}

/** Routes 2FA verification SMS through UnifiedActionGate and twilio-sms. */
export const isTwilioSmsConfigured = async (): Promise<boolean> =>
  (await import('../../twilio-sms.js')).isTwilioConfigured();

export async function sendGatedVerificationCode(
  to: string,
  code: string,
  userId: string,
  gate?: OutboundGateContext
): Promise<string | null> {
  const res = await runGated(
    { toolId: 'sendTextMessage', userId },
    { hasRecipient: Boolean(to), kind: 'verification_code' },
    async () => (await import('../../twilio-sms.js')).sendVerificationCode(to, code),
    gate
  );
  return res.ok ? res.value : null;
}

/** Routes LiveKit SIP participant dialing through UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export async function dialGatedSipParticipant(
  params: {
    livekitUrl: string;
    livekitApiKey: string;
    livekitApiSecret: string;
    trunkId: string;
    phone: string;
    roomName: string;
    options: Record<string, unknown>;
    userId: string;
  },
  gate?: OutboundGateContext
): Promise<{ participantId: string }> {
  const res = await runGated(
    { toolId: 'makePhoneCall', userId: params.userId, destination: params.phone },
    { roomName: params.roomName, hasTrunk: Boolean(params.trunkId) },
    async () => {
      const { SipClient } = await import('livekit-server-sdk');
      const sip = new SipClient(params.livekitUrl, params.livekitApiKey, params.livekitApiSecret);
      return sip.createSipParticipant(
        params.trunkId,
        params.phone,
        params.roomName,
        params.options as never
      );
    },
    gate
  );
  if (res.ok) return res.value;
  throw new Error(res.refusal);
}
