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

// ============================================================================
// UNIFIED INITIALIZATION
// ============================================================================

import {
  initializeSMSDelivery,
  isSMSDeliveryAvailable,
  sendSMS,
  type SMSDeliveryConfig,
  type SMSMessage,
} from './sms-delivery.js';
import {
  initializePushNotifications,
  isPushNotificationsAvailable,
  sendPushNotification,
  type PushNotificationConfig,
} from './push-notifications.js';
import { sendEmail, isEmailDeliveryAvailable } from './email-delivery.js';
import { startQueueProcessor, stopQueueProcessor } from './delivery-tracker.js';
import { hasPushDevice } from './push-reach.js';
import { getFirestoreClient } from '../firestore-persistence.js';
import { sharedHeld } from '../minor-care-shared-hold.js';
import { heldSender } from '../checkin-replies.js';
import { getLogger } from '../../../utils/safe-logger.js';

const log = getLogger().child({ module: 'delivery' });

export interface DeliveryConfig {
  sms?: SMSDeliveryConfig;
  push?: PushNotificationConfig;
  queueProcessorIntervalMs?: number;
}

let initialized = false;

/**
 * Initialize all delivery services
 */
export function initializeDeliveryServices(config: DeliveryConfig): void {
  if (initialized) {
    log.warn('Delivery services already initialized');
    return;
  }

  log.info('🚀 Initializing delivery services');

  // Initialize SMS if configured
  if (config.sms) {
    try {
      initializeSMSDelivery(config.sms);
    } catch (error) {
      log.warn({ error }, 'SMS delivery initialization failed');
    }
  }

  // Email needs no init: it goes through the Workspace transport (email-transport).

  // Initialize push notifications if configured
  if (config.push) {
    try {
      initializePushNotifications(config.push);
    } catch (error) {
      log.warn({ error }, 'Push notification initialization failed');
    }
  }

  // Start queue processor
  startQueueProcessor(config.queueProcessorIntervalMs || 5000);

  initialized = true;
  log.info('✅ Delivery services initialized');
}

// ============================================================================
// UNIFIED DELIVERY FUNCTION
// ============================================================================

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
      case 'sms': {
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
      }

      case 'email': {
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
      }

      case 'push': {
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
      }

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

/**
 * Get user phone number from profile
 */
async function getUserPhoneNumber(userId: string): Promise<string | null> {
  try {
    const db = getFirestoreClient();
    if (!db) return null;
    const doc = await db.collection('profiles').doc(userId).get();
    return doc.data()?.phoneNumber || null;
  } catch {
    return null;
  }
}

/**
 * Get user email from profile
 */
async function getUserEmail(userId: string): Promise<string | null> {
  try {
    const db = getFirestoreClient();
    if (!db) return null;
    const doc = await db.collection('profiles').doc(userId).get();
    return doc.data()?.email || null;
  } catch {
    return null;
  }
}

/**
 * Get user name from profile
 */
async function getUserName(userId: string): Promise<string | null> {
  try {
    const db = getFirestoreClient();
    if (!db) return null;
    const doc = await db.collection('profiles').doc(userId).get();
    const data = doc.data();
    return data?.displayName || data?.firstName || data?.name || null;
  } catch {
    return null;
  }
}

/**
 * Shutdown all delivery services
 */
export function shutdownDeliveryServices(): void {
  stopQueueProcessor();
  initialized = false;
  log.info('Delivery services shut down');
}

export interface LiveKitSipConferencePort {
  readonly addSipParticipant: (params: {
    readonly roomName: string;
    readonly sipTrunkId: string;
    readonly destinationNumber: string;
    readonly participantIdentity: string;
    readonly participantName: string;
  }) => Promise<{ readonly participantId: string; readonly sipCallId?: string }>;
  readonly speakBriefingWhisper?: (
    roomName: string,
    ownerIdentity: string,
    summary: string
  ) => Promise<void>;
  readonly removeAgentFromRoom?: (roomName: string, agentIdentity: string) => Promise<void>;
}

/**
 * Approved LiveKit SIP conference gateway adapter (L4, invoked only behind
 * `UnifiedActionGate` from `WarmConferenceCallManager`).
 */
export function createLiveKitSipConferencePort(config: {
  readonly livekitUrl: string;
  readonly livekitApiKey: string;
  readonly livekitApiSecret: string;
}): LiveKitSipConferencePort {
  return {
    addSipParticipant: async (params) => {
      const { SipClient } = await import('livekit-server-sdk');
      const client = new SipClient(
        config.livekitUrl,
        config.livekitApiKey,
        config.livekitApiSecret
      );
      const participant = await client.createSipParticipant(
        params.sipTrunkId,
        params.destinationNumber,
        params.roomName,
        {
          participantIdentity: params.participantIdentity,
          participantName: params.participantName,
        }
      );
      return { participantId: participant.participantId, sipCallId: participant.sipCallId };
    },
    removeAgentFromRoom: async (roomName, agentIdentity) => {
      const { RoomServiceClient } = await import('livekit-server-sdk');
      const rooms = new RoomServiceClient(
        config.livekitUrl,
        config.livekitApiKey,
        config.livekitApiSecret
      );
      await rooms.removeParticipant(roomName, agentIdentity);
    },
  };
}
