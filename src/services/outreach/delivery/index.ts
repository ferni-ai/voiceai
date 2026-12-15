/** Delivery services index — centralized exports & ActionGate-wrapped delivery helpers. */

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
  type DeliveryRecord as SMSDeliveryRecord,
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
  type EmailDeliveryRecord,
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

import {
  getEmailSender,
  type EmailSendResult,
  type OutgoingEmail,
} from '../../email-transport/index.js';
export type { EmailSendResult, OutgoingEmail };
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
import {
  initializeSMSDelivery,
  sendSMS,
  isSMSDeliveryAvailable,
  type SMSDeliveryConfig,
  type SMSMessage,
  type SMSDeliveryResult,
} from './sms-delivery.js';
import {
  initializePushNotifications,
  sendPushNotification,
  isPushNotificationsAvailable,
  type PushNotificationConfig,
} from './push-notifications.js';
import { startQueueProcessor, stopQueueProcessor } from './delivery-tracker.js';
import { getLogger } from '../../../utils/safe-logger.js';
import {
  sendEmail,
  isEmailDeliveryAvailable,
  type EmailMessage,
  type EmailDeliveryResult,
} from './email-delivery.js';
import { hasPushDevice } from './push-reach.js';
import { getFirestoreClient } from '../firestore-persistence.js';
import { sharedHeld } from '../minor-care-shared-hold.js';
import { heldSender } from '../checkin-replies.js';
import { bridgeConfirmedOutboundExecution, type ActionSafetyState } from '../../actions/index.js';
import type { Env } from '../../../config/env-flag.js';

const log = getLogger().child({ module: 'delivery' });

export interface DeliveryConfig {
  sms?: SMSDeliveryConfig;
  push?: PushNotificationConfig;
  queueProcessorIntervalMs?: number;
}

let initialized = false;

export function initializeDeliveryServices(config: DeliveryConfig): void {
  if (initialized) {
    log.warn('Delivery services already initialized');
    return;
  }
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
        // Initiate proactive voice call via conversational call service
        log.info({ userId, personaId: persona }, 'Initiating proactive voice call');
        try {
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

          // Get user's phone and name for the call
          const userPhone = await getUserPhoneNumber(userId);
          const userName = await getUserName(userId);

          if (!userPhone) {
            return { success: false, channel, error: 'User phone number not found' };
          }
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
    return db ? ((await db.collection('profiles').doc(userId).get()).data() ?? null) : null;
  } catch {
    return null;
  }
}

const getUserPhoneNumber = async (userId: string): Promise<string | null> =>
  ((await getUserProfileData(userId))?.phoneNumber as string | undefined) || null;
const getUserEmail = async (userId: string): Promise<string | null> =>
  ((await getUserProfileData(userId))?.email as string | undefined) || null;
const getUserName = async (userId: string): Promise<string | null> => {
  const data = await getUserProfileData(userId);
  return ((data?.displayName || data?.firstName || data?.name) as string | undefined) || null;
};

/** Shutdown all delivery services */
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

async function runGated<T>(
  toolId: string,
  userId: string,
  args: Readonly<Record<string, unknown>>,
  execute: () => Promise<T>,
  gate?: OutboundGateContext
): Promise<{ ok: true; value: T } | { ok: false; refusal: string }> {
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: gate?.toolId ?? toolId,
      userId: userId || 'system',
      args,
      confirmed: gate?.confirmed ?? true,
      safety: gate?.safety ?? DEFAULT_OWNER_SAFETY,
      env: gate?.env,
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
    'sendEmail',
    message.userId || 'system',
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
    'sendTextMessage',
    message.userId || 'system',
    { hasRecipient: Boolean(message.to), bodyLength: message.body.length },
    async () => sendSMS(message),
    gate
  );
  return res.ok ? res.value : { success: false, error: res.refusal };
}

/** Routes Twilio SMS/MMS REST sends through UnifiedActionGate and the official twilio-sms owner. */
export async function sendGatedTwilioMessage(
  params: { to: string; body: string; mediaUrl?: string; userId: string },
  gate?: OutboundGateContext
): Promise<{
  ok: boolean;
  sid?: string;
  status?: number;
  notConfigured?: boolean;
  blocked?: boolean;
  error?: string;
}> {
  const env = gate?.env ?? process.env;
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_PHONE_NUMBER) {
    return { ok: false, notConfigured: true };
  }
  const res = await runGated(
    params.mediaUrl ? 'sendVoiceMessage' : 'sendTextMessage',
    params.userId,
    { hasRecipient: Boolean(params.to), hasMedia: Boolean(params.mediaUrl) },
    async () => {
      const { postTwilioRestMessage } = await import('../../external-apis/twilio-sms.js');
      return postTwilioRestMessage(
        { to: params.to, body: params.body, mediaUrl: params.mediaUrl },
        env
      );
    },
    { ...gate, env }
  );
  return res.ok ? res.value : { ok: false, blocked: true, error: res.refusal };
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
    'makePhoneCall',
    params.userId,
    { roomName: params.roomName, hasTrunk: Boolean(params.trunkId) },
    async () => {
      const { SipClient } = await import('livekit-server-sdk');
      const sipClient = new SipClient(
        params.livekitUrl,
        params.livekitApiKey,
        params.livekitApiSecret
      );
      return sipClient.createSipParticipant(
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

/** Returns the app email transport wrapped by UnifiedActionGate when UNIFIED_ACTION_GATE=on. */
export function getGatedEmailSender(): {
  readonly provider: string;
  isConfigured: () => boolean;
  send: (email: OutgoingEmail, gate?: OutboundGateContext) => Promise<EmailSendResult>;
} {
  const sender = getEmailSender();
  return {
    provider: sender.provider,
    isConfigured: () => sender.isConfigured(),
    send: async (email, gate) => {
      const res = await runGated(
        'sendEmail',
        email.metadata?.userId || 'system',
        { hasRecipient: Boolean(email.to) },
        () => sender.send(email),
        gate
      );
      return res.ok ? res.value : { ok: false, provider: sender.provider, error: res.refusal };
    },
  };
}
