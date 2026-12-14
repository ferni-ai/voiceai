import { getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { createLogger } from '../logger.js';
import type {
  ChannelDispatchRequest,
  ChannelDispatchResult,
  ChannelTransport,
  DeliveryChannel,
  DeliveryDecision,
  OutreachTrigger,
  WorkerConfig,
} from '../types.js';

const log = createLogger('delivery-adapter');

export interface DeliveryIntentResult {
  triggerId: string;
  status: 'delivered' | 'skipped' | 'failed' | 'processing';
  dryRun: boolean;
  channel: DeliveryChannel;
  messageId?: string;
  reason: string;
}

interface UserDeliveryContact {
  phone?: string;
  email?: string;
  pushTokens: string[];
  blockedReason?: string;
}

function buildOutreachMessage(trigger: OutreachTrigger): { title: string; body: string } {
  const titleByType: Record<OutreachTrigger['type'], string> = {
    commitment_check: 'Checking in on your commitment',
    emotional_support: 'Thinking of you',
    celebration: 'Quick celebration',
    reengagement: 'Hey from Ferni',
    wisdom_share: 'Something for you',
    gentle_nudge: 'Quick note from Ferni',
  };
  const body = trigger.commitment
    ? `${trigger.reason || 'Checking in'}: ${trigger.commitment}`
    : trigger.milestone
      ? `${trigger.reason || 'Milestone update'}: ${trigger.milestone}`
      : trigger.reason || 'Just checking in — how are you doing today?';
  return { title: titleByType[trigger.type] || 'Ferni', body };
}

async function loadUserDeliveryContact(
  config: WorkerConfig,
  userId: string
): Promise<UserDeliveryContact | null> {
  try {
    const docRef = config.db.collection('bogle_users').doc(userId) as unknown as {
      get?: () => Promise<{ exists?: boolean; data?: () => Record<string, unknown> | undefined }>;
    };
    if (typeof docRef?.get !== 'function') return null;
    const snap = await docRef.get();
    if (!snap?.exists) return null;
    const data = snap.data?.() ?? {};

    if (data.erasing === true) return { pushTokens: [], blockedReason: 'account is being erased' };
    if (data.minorHeld === true) return { pushTokens: [], blockedReason: 'minor-care hold active' };
    if (data.activeCrisis === true || data.emotionalState === 'crisis') {
      return { pushTokens: [], blockedReason: 'active crisis safety hold' };
    }
    if (data.outreachOptOut === true) {
      return { pushTokens: [], blockedReason: 'user opted out of outreach' };
    }

    const contact = (data.contact as Record<string, unknown> | undefined) ?? {};
    const phone =
      (typeof data.phone === 'string' && data.phone) ||
      (typeof data.phoneNumber === 'string' && data.phoneNumber) ||
      (typeof contact.phone === 'string' && contact.phone) ||
      undefined;
    const email =
      (typeof data.email === 'string' && data.email) ||
      (typeof contact.email === 'string' && contact.email) ||
      undefined;

    const rawTokens: string[] = [];
    if (Array.isArray(data.fcmTokens)) {
      for (const token of data.fcmTokens) {
        if (typeof token === 'string' && token) rawTokens.push(token);
      }
    }
    if (typeof data.pushToken === 'string' && data.pushToken) rawTokens.push(data.pushToken);
    if (typeof data.fcmToken === 'string' && data.fcmToken) rawTokens.push(data.fcmToken);

    return { phone, email, pushTokens: Array.from(new Set(rawTokens)) };
  } catch (error) {
    log.warn({ userId, error: String(error) }, 'Failed to load user delivery contact');
    return null;
  }
}

async function sendViaFcm(
  request: ChannelDispatchRequest
): Promise<ChannelDispatchResult> {
  const tokens = request.recipient?.pushTokens ?? [];
  if (tokens.length === 0) {
    return { status: 'deferred', reason: 'no push device token registered for user' };
  }
  if (getApps().length === 0) {
    return { status: 'deferred', reason: 'firebase messaging not initialized' };
  }
  const { title, body } = buildOutreachMessage(request.trigger);
  const messaging = getMessaging();
  if (tokens.length === 1) {
    const messageId = await messaging.send({
      token: tokens[0],
      notification: { title, body },
      data: {
        triggerId: request.trigger.id,
        type: request.trigger.type,
        userId: request.trigger.userId,
      },
    });
    return { status: 'delivered', messageId, reason: 'push delivered via fcm' };
  }
  const res = await messaging.sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: {
      triggerId: request.trigger.id,
      type: request.trigger.type,
      userId: request.trigger.userId,
    },
  });
  if (res.successCount > 0) {
    const firstId = res.responses.find((r) => r.success && r.messageId)?.messageId;
    return { status: 'delivered', messageId: firstId, reason: 'push delivered via fcm' };
  }
  return {
    status: 'failed',
    reason: `fcm multicast failed for all ${tokens.length} token(s)`,
  };
}

async function sendViaTwilioSms(
  request: ChannelDispatchRequest,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch
): Promise<ChannelDispatchResult> {
  const accountSid = env.TWILIO_ACCOUNT_SID;
  const authToken = env.TWILIO_AUTH_TOKEN;
  const fromNumber = env.TWILIO_PHONE_NUMBER;
  const to = request.recipient?.phone;
  if (!accountSid || !authToken || !fromNumber) {
    return { status: 'deferred', reason: 'sms transport not configured (missing Twilio credentials)' };
  }
  if (!to) {
    return { status: 'deferred', reason: 'no recipient phone number available for sms' };
  }
  const { body } = buildOutreachMessage(request.trigger);
  const response = await fetchImpl(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: fromNumber, Body: body }),
    }
  );
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return {
      status: 'failed',
      reason: `twilio sms failed (HTTP ${response.status})${errText ? `: ${errText.slice(0, 160)}` : ''}`,
    };
  }
  const payload = (await response.json()) as { sid?: string };
  return { status: 'delivered', messageId: payload.sid, reason: 'sms delivered via twilio' };
}

async function sendViaEmailWebhook(
  request: ChannelDispatchRequest,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch
): Promise<ChannelDispatchResult> {
  const webhookUrl = env.OUTREACH_EMAIL_WEBHOOK_URL;
  const to = request.recipient?.email;
  if (!webhookUrl) {
    return { status: 'deferred', reason: 'email transport not configured' };
  }
  if (!to) {
    return { status: 'deferred', reason: 'no recipient email address available' };
  }
  const { title, body } = buildOutreachMessage(request.trigger);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.OUTREACH_EMAIL_WEBHOOK_TOKEN) {
    headers.Authorization = `Bearer ${env.OUTREACH_EMAIL_WEBHOOK_TOKEN}`;
  }
  const response = await fetchImpl(webhookUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      triggerId: request.trigger.id,
      userId: request.trigger.userId,
      to,
      subject: title,
      text: body,
      type: request.trigger.type,
    }),
  });
  if (!response.ok) {
    return { status: 'failed', reason: `email transport failed (HTTP ${response.status})` };
  }
  const payload = (await response.json().catch(() => ({}))) as { messageId?: string };
  return { status: 'delivered', messageId: payload.messageId, reason: 'email delivered' };
}

export function createDefaultChannelTransport(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch
): ChannelTransport {
  return {
    async send(request: ChannelDispatchRequest): Promise<ChannelDispatchResult> {
      switch (request.channel) {
        case 'push':
          return sendViaFcm(request);
        case 'sms':
          return sendViaTwilioSms(request, env, fetchImpl);
        case 'email':
          return sendViaEmailWebhook(request, env, fetchImpl);
      }
    },
  };
}

export async function fulfillDeliveryIntent(
  config: WorkerConfig,
  trigger: OutreachTrigger,
  decision: DeliveryDecision
): Promise<DeliveryIntentResult> {
  const { db, dryRun = false } = config;
  const triggerRef = db.collection('outreach_triggers').doc(trigger.id);

  if (!decision.shouldDeliver || decision.channel === 'none') {
    const reason = decision.reason || 'not eligible';
    await triggerRef.update({
      status: 'skipped',
      processedAt: new Date(),
      cancelReason: reason,
      dryRun,
    });
    return {
      triggerId: trigger.id,
      status: 'skipped',
      dryRun,
      channel: decision.channel,
      reason,
    };
  }

  const deliveryIntent = {
    channel: decision.channel,
    delayMinutes: decision.delayMinutes,
    reason: decision.reason,
    recordedAt: new Date().toISOString(),
  };

  if (dryRun) {
    log.info({ triggerId: trigger.id, deliveryIntent }, '[DRY RUN] Delivery intent recorded');
    await triggerRef.update({
      status: 'delivered',
      processedAt: new Date(),
      deliveredAt: new Date(),
      dryRun: true,
      deliveryIntent,
      decision: {
        channel: decision.channel,
        delayMinutes: decision.delayMinutes,
        reason: decision.reason,
      },
    });
    return {
      triggerId: trigger.id,
      status: 'delivered',
      dryRun: true,
      channel: decision.channel,
      reason: decision.reason,
    };
  }

  try {
    const contact = await loadUserDeliveryContact(config, trigger.userId);
    if (contact?.blockedReason) {
      await triggerRef.update({
        status: 'skipped',
        processedAt: new Date(),
        cancelReason: contact.blockedReason,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'skipped',
        dryRun: false,
        channel: decision.channel,
        reason: contact.blockedReason,
      };
    }

    const transport =
      config.transport ?? createDefaultChannelTransport(config.env ?? process.env, config.fetchImpl ?? fetch);
    const dispatch = await transport.send({
      trigger,
      channel: decision.channel,
      delayMinutes: decision.delayMinutes,
      reason: decision.reason,
      recipient: contact
        ? { phone: contact.phone, email: contact.email, pushTokens: contact.pushTokens }
        : undefined,
    });

    if (dispatch.status === 'delivered') {
      await triggerRef.update({
        status: 'delivered',
        processedAt: new Date(),
        deliveredAt: new Date(),
        ...(dispatch.messageId ? { messageId: dispatch.messageId } : {}),
        decision: {
          channel: decision.channel,
          delayMinutes: decision.delayMinutes,
          reason: decision.reason,
        },
        deliveryIntent,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'delivered',
        dryRun: false,
        channel: decision.channel,
        messageId: dispatch.messageId,
        reason: dispatch.reason,
      };
    }

    if (dispatch.status === 'skipped') {
      await triggerRef.update({
        status: 'skipped',
        processedAt: new Date(),
        cancelReason: dispatch.reason,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'skipped',
        dryRun: false,
        channel: decision.channel,
        reason: dispatch.reason,
      };
    }

    if (dispatch.status === 'failed') {
      await triggerRef.update({
        status: 'failed',
        processedAt: new Date(),
        error: dispatch.reason,
        decision: {
          channel: decision.channel,
          delayMinutes: decision.delayMinutes,
          reason: decision.reason,
        },
        deliveryIntent,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'failed',
        dryRun: false,
        channel: decision.channel,
        reason: dispatch.reason,
      };
    }

    await triggerRef.update({
      status: 'processing',
      processedAt: new Date(),
      decision: {
        channel: decision.channel,
        delayMinutes: decision.delayMinutes,
        reason: decision.reason,
      },
      deliveryIntent,
      dryRun: false,
      deliveryNote: 'intent-recorded-awaiting-channel-send',
      deferReason: dispatch.reason,
    });

    return {
      triggerId: trigger.id,
      status: 'processing',
      dryRun: false,
      channel: decision.channel,
      reason: dispatch.reason,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await triggerRef.update({
      status: 'failed',
      processedAt: new Date(),
      error: message,
    });
    return {
      triggerId: trigger.id,
      status: 'failed',
      dryRun: false,
      channel: decision.channel,
      reason: message,
    };
  }
}
