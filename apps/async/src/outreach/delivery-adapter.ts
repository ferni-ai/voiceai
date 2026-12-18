import { isIP } from 'node:net';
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
const HTTP_TIMEOUT_MS = 10_000;
const TWILIO_ACCOUNT_SID_RE = /^AC[a-fA-F0-9]{32}$/;

export interface DeliveryIntentResult {
  triggerId: string;
  status: 'delivered' | 'skipped' | 'failed' | 'processing';
  dryRun: boolean;
  channel: DeliveryChannel;
  messageId?: string;
  reason: string;
}

const VALID_ASYNC_CHANNELS = new Set<Exclude<DeliveryChannel, 'none'>>(['push', 'sms', 'email']);

function parseTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    return date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : null;
  }
  return null;
}

function parseClockMinutes(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const hour = Math.trunc(value);
    if (hour === 24) return 0;
    return hour >= 0 && hour <= 23 ? hour * 60 : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(trimmed);
    if (!match) return null;
    const hour = Number.parseInt(match[1], 10);
    const minute = match[2] ? Number.parseInt(match[2], 10) : 0;
    if (hour === 24 && minute === 0) return 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return hour * 60 + minute;
  }
  return null;
}

function resolveTimezone(userData: Record<string, unknown>): string {
  const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
  const messagingPrefs = userData.messagingPrefs as Record<string, unknown> | undefined;
  const contactInfo = userData.contactInfo as Record<string, unknown> | undefined;
  const candidates = [
    prefs?.timezone,
    messagingPrefs?.timezone,
    userData.timezone,
    contactInfo?.timezone,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate.trim() });
        return candidate.trim();
      } catch {
        // Ignore invalid timezone strings
      }
    }
  }
  return 'America/Los_Angeles';
}

function getLocalMinutesOfDay(timezone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).formatToParts(now);
  const hour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  return (hour % 24) * 60 + minute;
}

export function getQuietHoursRemainingMinutes(
  userData: Record<string, unknown>,
  now: Date = new Date(),
  opts: { useDefault?: boolean } = {}
): number {
  const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
  const messagingPrefs = userData.messagingPrefs as Record<string, unknown> | undefined;
  const prefQuiet = prefs?.quietHours as Record<string, unknown> | undefined;
  const msgQuiet = messagingPrefs?.quietHours as Record<string, unknown> | undefined;

  let startMin: number | null = null;
  let endMin: number | null = null;

  if (prefQuiet && typeof prefQuiet === 'object') {
    if (prefQuiet.enabled === false) return 0;
    startMin = parseClockMinutes(prefQuiet.start);
    endMin = parseClockMinutes(prefQuiet.end);
  }
  if (startMin === null || endMin === null) {
    const startCandidate = parseClockMinutes(prefs?.quietHoursStart);
    const endCandidate = parseClockMinutes(prefs?.quietHoursEnd);
    if (startCandidate !== null && endCandidate !== null) {
      startMin = startCandidate;
      endMin = endCandidate;
    }
  }
  if ((startMin === null || endMin === null) && msgQuiet && typeof msgQuiet === 'object') {
    if (msgQuiet.enabled === false) return 0;
    const startCandidate = parseClockMinutes(msgQuiet.start);
    const endCandidate = parseClockMinutes(msgQuiet.end);
    if (startCandidate !== null && endCandidate !== null) {
      startMin = startCandidate;
      endMin = endCandidate;
    }
  }
  if (startMin === null || endMin === null) {
    if (!opts.useDefault) return 0;
    startMin = 22 * 60;
    endMin = 8 * 60;
  }
  if (startMin === endMin) return 0;

  const localMin = getLocalMinutesOfDay(resolveTimezone(userData), now);
  if (startMin > endMin) {
    if (localMin >= startMin) return 1440 - localMin + endMin;
    if (localMin < endMin) return endMin - localMin;
    return 0;
  }
  if (localMin >= startMin && localMin < endMin) {
    return endMin - localMin;
  }
  return 0;
}

export function getOutreachBlockReason(
  userData: Record<string, unknown>,
  now: Date = new Date()
): string | null {
  if (userData.erasing === true) return 'account is being erased';
  if (userData.minorHeld === true) return 'minor-care hold active';
  if (userData.activeCrisis === true || userData.emotionalState === 'crisis') {
    return 'active crisis safety hold';
  }
  if (userData.outreachOptOut === true) return 'user opted out of outreach';

  const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
  if (prefs?.enabled === false) return 'user disabled outreach';

  const freq =
    typeof prefs?.proactiveFrequency === 'string' ? prefs.proactiveFrequency.toLowerCase() : '';
  if (freq === 'off' || freq === 'none') return 'proactive outreach frequency is off';

  const pauseCandidates = [userData.pauseUntil, prefs?.pauseUntil, prefs?.proactiveSnoozeUntil];
  for (const candidate of pauseCandidates) {
    const pauseMs = parseTimestampMs(candidate);
    if (pauseMs !== null && pauseMs > now.getTime()) {
      return 'outreach paused';
    }
  }

  return null;
}

export function getAllowedAsyncChannels(
  userData: Record<string, unknown>
): Array<Exclude<DeliveryChannel, 'none'>> | null {
  const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
  const rawChannels = Array.isArray(prefs?.allowedChannels)
    ? prefs.allowedChannels
    : Array.isArray(prefs?.channels)
      ? prefs.channels
      : null;
  if (!rawChannels) return null;
  const allowed: Array<Exclude<DeliveryChannel, 'none'>> = [];
  for (const entry of rawChannels) {
    if (
      typeof entry === 'string' &&
      VALID_ASYNC_CHANNELS.has(entry as Exclude<DeliveryChannel, 'none'>)
    ) {
      const ch = entry as Exclude<DeliveryChannel, 'none'>;
      if (!allowed.includes(ch)) allowed.push(ch);
    }
  }
  return allowed;
}

export function getDailyOutreachCap(userData: Record<string, unknown>): number {
  const prefs = userData.outreachPreferences as Record<string, unknown> | undefined;
  const freq =
    typeof prefs?.proactiveFrequency === 'string' ? prefs.proactiveFrequency.toLowerCase() : '';
  if (freq === 'off' || freq === 'none') return 0;
  if (freq === 'light' || freq === 'gentle' || freq === 'low') return 1;
  if (freq === 'high' || freq === 'frequent') return 3;
  return 2;
}

interface UserDeliveryContact {
  phone?: string;
  email?: string;
  pushTokens: string[];
  blockedReason?: string;
  allowedChannels?: Array<Exclude<DeliveryChannel, 'none'>> | null;
  quietHoursRemainingMinutes?: number;
}

type ContactLookupResult =
  | { ok: true; contact: UserDeliveryContact | null }
  | { ok: false; reason: 'contact_lookup_failed' };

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

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    host === 'metadata.goog'
  ) {
    return true;
  }
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const [a, b] = host.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (ipVersion === 6) {
    return (
      host === '::' ||
      host === '::1' ||
      host === '0:0:0:0:0:0:0:1' ||
      host.startsWith('::ffff:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/.test(host)
    );
  }
  return false;
}

function validateWebhookUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || isPrivateOrBlockedHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function loadUserDeliveryContact(
  config: WorkerConfig,
  userId: string
): Promise<ContactLookupResult> {
  try {
    const docRef = config.db.collection('bogle_users').doc(userId) as unknown as {
      get?: () => Promise<{ exists?: boolean; data?: () => Record<string, unknown> | undefined }>;
    };
    if (typeof docRef?.get !== 'function') {
      log.warn({ userId }, 'User delivery contact lookup unavailable; failing closed');
      return { ok: false, reason: 'contact_lookup_failed' };
    }
    const snap = await docRef.get();
    if (!snap?.exists) return { ok: true, contact: null };
    const data = snap.data?.() ?? {};

    const blockReason = getOutreachBlockReason(data);
    if (blockReason) {
      return { ok: true, contact: { pushTokens: [], blockedReason: blockReason } };
    }

    const allowedChannels = getAllowedAsyncChannels(data);
    const quietHoursRemainingMinutes = getQuietHoursRemainingMinutes(data, new Date(), {
      useDefault: false,
    });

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

    return {
      ok: true,
      contact: {
        phone,
        email,
        pushTokens: Array.from(new Set(rawTokens)),
        allowedChannels,
        quietHoursRemainingMinutes,
      },
    };
  } catch (error) {
    log.warn({ userId, error: String(error) }, 'Failed to load user delivery contact');
    return { ok: false, reason: 'contact_lookup_failed' };
  }
}

async function sendViaFcm(request: ChannelDispatchRequest): Promise<ChannelDispatchResult> {
  const tokens = request.recipient?.pushTokens ?? [];
  if (tokens.length === 0) {
    return { status: 'deferred', reason: 'no push device token registered for user' };
  }
  if (getApps().length === 0) {
    return { status: 'deferred', reason: 'firebase messaging not initialized' };
  }
  const { title, body } = buildOutreachMessage(request.trigger);
  const data = {
    triggerId: request.trigger.id,
    type: request.trigger.type,
    userId: request.trigger.userId,
  };
  const messaging = getMessaging();
  if (tokens.length === 1) {
    const messageId = await messaging.send({
      token: tokens[0],
      notification: { title, body },
      data,
    });
    return { status: 'delivered', messageId, reason: 'push delivered via fcm' };
  }
  const res = await messaging.sendEachForMulticast({ tokens, notification: { title, body }, data });
  if (res.successCount > 0) {
    const firstId = res.responses.find((r) => r.success && r.messageId)?.messageId;
    return { status: 'delivered', messageId: firstId, reason: 'push delivered via fcm' };
  }
  return { status: 'failed', reason: `fcm multicast failed for all ${tokens.length} token(s)` };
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
    return {
      status: 'deferred',
      reason: 'sms transport not configured (missing Twilio credentials)',
    };
  }
  if (!TWILIO_ACCOUNT_SID_RE.test(accountSid)) {
    return { status: 'failed', reason: 'invalid Twilio account SID format' };
  }
  if (!to) {
    return { status: 'deferred', reason: 'no recipient phone number available for sms' };
  }
  const { body } = buildOutreachMessage(request.trigger);
  const response = await fetchImpl(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: fromNumber, Body: body }),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }
  );
  if (!response.ok) {
    let errorCode: number | undefined;
    try {
      const parsed = (await response.json()) as { code?: unknown };
      if (typeof parsed?.code === 'number' && Number.isFinite(parsed.code)) errorCode = parsed.code;
    } catch {
      // Never persist raw Twilio response bodies (4xx bodies can echo phone numbers / PII).
    }
    return {
      status: 'failed',
      reason: errorCode
        ? `twilio sms failed (HTTP ${response.status}, code ${errorCode})`
        : `twilio sms failed (HTTP ${response.status})`,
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
  if (!webhookUrl) return { status: 'deferred', reason: 'email transport not configured' };
  const safeWebhookUrl = validateWebhookUrl(webhookUrl);
  if (!safeWebhookUrl) {
    return { status: 'failed', reason: 'email webhook URL rejected (must be a public https URL)' };
  }
  if (!to) return { status: 'deferred', reason: 'no recipient email address available' };
  const { title, body } = buildOutreachMessage(request.trigger);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.OUTREACH_EMAIL_WEBHOOK_TOKEN) {
    headers.Authorization = `Bearer ${env.OUTREACH_EMAIL_WEBHOOK_TOKEN}`;
  }
  const response = await fetchImpl(safeWebhookUrl, {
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
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!response.ok) {
    return { status: 'failed', reason: `email transport failed (HTTP ${response.status})` };
  }
  const payload = (await response.json().catch(() => ({}))) as { messageId?: string };
  return { status: 'delivered', messageId: payload.messageId, reason: 'email delivered' };
}

function createDefaultChannelTransport(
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

async function persistDispatchOutcome(
  triggerRef: FirebaseFirestore.DocumentReference,
  triggerId: string,
  decision: DeliveryDecision,
  deliveryIntent: Record<string, unknown>,
  dispatch: ChannelDispatchResult
): Promise<DeliveryIntentResult> {
  const base = {
    processedAt: new Date(),
    decision: {
      channel: decision.channel,
      delayMinutes: decision.delayMinutes,
      reason: decision.reason,
    },
    deliveryIntent,
    dryRun: false,
  };
  if (dispatch.status === 'delivered') {
    await triggerRef.update({
      ...base,
      status: 'delivered',
      deliveredAt: new Date(),
      ...(dispatch.messageId ? { messageId: dispatch.messageId } : {}),
    });
    return {
      triggerId,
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
      triggerId,
      status: 'skipped',
      dryRun: false,
      channel: decision.channel,
      reason: dispatch.reason,
    };
  }
  if (dispatch.status === 'failed') {
    await triggerRef.update({ ...base, status: 'failed', error: dispatch.reason });
    return {
      triggerId,
      status: 'failed',
      dryRun: false,
      channel: decision.channel,
      reason: dispatch.reason,
    };
  }
  await triggerRef.update({
    ...base,
    status: 'processing',
    deliveryNote: 'intent-recorded-awaiting-channel-send',
    deferReason: dispatch.reason,
  });
  return {
    triggerId,
    status: 'processing',
    dryRun: false,
    channel: decision.channel,
    reason: dispatch.reason,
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
    return { triggerId: trigger.id, status: 'skipped', dryRun, channel: decision.channel, reason };
  }

  const decisionSummary = {
    channel: decision.channel,
    delayMinutes: decision.delayMinutes,
    reason: decision.reason,
  };
  const deliveryIntent = { ...decisionSummary, recordedAt: new Date().toISOString() };

  if (dryRun) {
    log.info({ triggerId: trigger.id, deliveryIntent }, '[DRY RUN] Delivery intent recorded');
    await triggerRef.update({
      status: 'delivered',
      processedAt: new Date(),
      deliveredAt: new Date(),
      dryRun: true,
      deliveryIntent,
      decision: decisionSummary,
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
    const lookup = await loadUserDeliveryContact(config, trigger.userId);
    if (!lookup.ok) {
      await triggerRef.update({
        status: 'failed',
        processedAt: new Date(),
        error: lookup.reason,
        decision: decisionSummary,
        deliveryIntent,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'failed',
        dryRun: false,
        channel: decision.channel,
        reason: lookup.reason,
      };
    }

    const contact = lookup.contact;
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

    if (
      contact?.allowedChannels !== undefined &&
      contact.allowedChannels !== null &&
      !contact.allowedChannels.includes(decision.channel)
    ) {
      const reason = `channel ${decision.channel} not permitted by user preferences`;
      await triggerRef.update({
        status: 'skipped',
        processedAt: new Date(),
        cancelReason: reason,
        dryRun: false,
      });
      return {
        triggerId: trigger.id,
        status: 'skipped',
        dryRun: false,
        channel: decision.channel,
        reason,
      };
    }

    const quietDelayMinutes = contact?.quietHoursRemainingMinutes ?? 0;
    const effectiveDelayMinutes = Math.max(decision.delayMinutes || 0, quietDelayMinutes);
    if (effectiveDelayMinutes > 0) {
      const deferredUntil = new Date(Date.now() + effectiveDelayMinutes * 60_000);
      const deferReason =
        quietDelayMinutes > 0 && !(decision.delayMinutes && decision.delayMinutes > 0)
          ? 'user is in quiet hours'
          : decision.reason || `deferred for ${effectiveDelayMinutes} minutes`;
      await triggerRef.update({
        status: 'processing',
        processedAt: new Date(),
        deferredUntil,
        delayMinutes: effectiveDelayMinutes,
        deferReason,
        decision: decisionSummary,
        deliveryIntent,
        dryRun: false,
        deliveryNote: 'deferred-by-delivery-decision',
      });
      return {
        triggerId: trigger.id,
        status: 'processing',
        dryRun: false,
        channel: decision.channel,
        reason: deferReason,
      };
    }

    const transport =
      config.transport ??
      createDefaultChannelTransport(config.env ?? process.env, config.fetchImpl ?? fetch);
    const dispatch = await transport.send({
      trigger,
      channel: decision.channel,
      delayMinutes: decision.delayMinutes,
      reason: decision.reason,
      recipient: contact
        ? { phone: contact.phone, email: contact.email, pushTokens: contact.pushTokens }
        : undefined,
    });
    return await persistDispatchOutcome(triggerRef, trigger.id, decision, deliveryIntent, dispatch);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await triggerRef.update({ status: 'failed', processedAt: new Date(), error: message });
    return {
      triggerId: trigger.id,
      status: 'failed',
      dryRun: false,
      channel: decision.channel,
      reason: message,
    };
  }
}
