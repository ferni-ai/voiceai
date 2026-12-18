/**
 * Twilio SMS Service
 *
 * Simple SMS sending via Twilio. Used for 2FA verification,
 * appointment reminders, and other outreach.
 */

import { getLogger } from '../../utils/safe-logger.js';
import { consentBlocks } from '../../utils/consent-port.js';
import { getCircuitBreaker } from '../../utils/circuit-breaker.js';
import { bridgeConfirmedOutboundExecution, type ActionSafetyState } from '../actions/index.js';
import type { Env } from '../../config/env-flag.js';

const log = getLogger().child({ module: 'TwilioSMS' });

// Circuit breaker for Twilio API - prevents hammering a failing service
const twilioCircuitBreaker = getCircuitBreaker('twilio-sms', {
  failureThreshold: 5, // Open circuit after 5 failures
  resetTimeout: 60_000, // Try again after 60s (Twilio errors often need time to clear)
  successThreshold: 2, // Need 2 successes to close
});

// Lazy-loaded Twilio client
let twilioClient: ReturnType<typeof import('twilio')> | null = null;

/**
 * Get or create the Twilio client
 */
async function getTwilioClient() {
  if (twilioClient) return twilioClient;

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!accountSid || !authToken) {
    log.warn('Twilio not configured - SMS sending disabled');
    return null;
  }

  try {
    const twilio = await import('twilio');
    twilioClient = twilio.default(accountSid, authToken);
    log.info('Twilio client initialized');
    return twilioClient;
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to initialize Twilio client');
    return null;
  }
}

/**
 * Check if Twilio SMS is configured
 */
export function isTwilioConfigured(): boolean {
  return !!(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_PHONE_NUMBER
  );
}

/**
 * Send an SMS message (with circuit breaker protection)
 *
 * @param to - Phone number to send to (E.164 format)
 * @param body - Message body
 * @param opts - The account it is for, and askedNow for a code asked for just now
 *   (MINOR_CARE_SHARED_HOLD: never to an account or number a call held under 18, unless askedNow)
 * @returns Message SID if successful, null if failed
 */
export async function sendSMS(
  to: string,
  body: string,
  opts: { userId?: string; askedNow?: boolean } = {}
): Promise<string | null> {
  const client = await getTwilioClient();
  const from = process.env.TWILIO_PHONE_NUMBER;

  if (!client || !from) {
    log.warn({ to: to.slice(-4) }, 'SMS not sent - Twilio not configured');
    return null;
  }
  // MESSAGING_PIPELINE: stops at an opt-out (consent/{phoneHash}).
  const refused = await consentBlocks(to, 'sms', true);
  if (refused) {
    log.info({ to: to.slice(-4), refused }, 'SMS not sent - consent');
    return null;
  }
  const { directSendHeld } = await import('../communication-service.js');
  if (await directSendHeld(to, 'text', opts)) return null;

  // Check if circuit breaker allows the request
  if (!twilioCircuitBreaker.canRequest()) {
    log.warn({ to: to.slice(-4) }, 'SMS not sent - Twilio circuit breaker is open');
    return null;
  }

  try {
    return await twilioCircuitBreaker.execute(async () => {
      // Ensure phone number is in E.164 format
      const formattedTo = formatPhoneNumber(to);

      const message = await client.messages.create({
        body,
        to: formattedTo,
        from,
      });

      log.info(
        { messageSid: message.sid, to: formattedTo.slice(-4), status: message.status },
        '📱 SMS sent successfully'
      );

      return message.sid;
    });
  } catch (error) {
    log.error({ error: String(error), to: to.slice(-4) }, '❌ Failed to send SMS');
    return null;
  }
}

/**
 * Send a verification code SMS
 *
 * @param to - Phone number
 * @param code - 6-digit verification code
 * @returns Message SID if successful
 */
export async function sendVerificationCode(to: string, code: string): Promise<string | null> {
  const message = `Your Ferni code is ${code}. Just making sure it's really you! 💚`;
  return sendSMS(to, message, { askedNow: true }); // the code they asked for goes
}

/**
 * Send an appointment reminder SMS
 *
 * @param to - Phone number
 * @param appointmentDetails - Details about the appointment
 * @returns Message SID if successful
 */
export async function sendAppointmentReminder(
  to: string,
  appointmentDetails: {
    title: string;
    date: string;
    time: string;
    location?: string;
  }
): Promise<string | null> {
  let message = `Hey! Quick reminder: ${appointmentDetails.title} on ${appointmentDetails.date} at ${appointmentDetails.time}`;
  if (appointmentDetails.location) {
    message += ` at ${appointmentDetails.location}`;
  }
  message += '. You got this! 💚 -Ferni';
  return sendSMS(to, message);
}

/**
 * Send a check-in SMS
 *
 * @param to - Phone number
 * @param message - Personalized check-in message
 * @returns Message SID if successful
 */
export async function sendCheckIn(to: string, message: string): Promise<string | null> {
  // Add Ferni signature
  const fullMessage = `${message} 💚 -Ferni`;
  return sendSMS(to, fullMessage);
}

/**
 * Format phone number to E.164 format
 */
function formatPhoneNumber(phone: string): string {
  // Remove all non-digit characters
  const digits = phone.replace(/\D/g, '');

  // If it's 10 digits, assume US number and add +1
  if (digits.length === 10) {
    return `+1${digits}`;
  }

  // If it's 11 digits starting with 1, add +
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  }

  // If it already starts with +, return as-is
  if (phone.startsWith('+')) {
    return phone;
  }

  // Otherwise, assume it needs a + prefix
  return `+${digits}`;
}

export interface TwilioRestCredentials {
  accountSid: string;
  authToken: string;
  phoneNumber?: string;
}

/** Sends an SMS or MMS directly via Twilio's Messages REST endpoint (official sms-send owner). */
async function postTwilioRestMessage(
  params: {
    to: string;
    body: string;
    mediaUrl?: string;
    timeoutMs?: number;
    credentials?: TwilioRestCredentials;
  },
  env: Record<string, string | undefined> = process.env
): Promise<{
  ok: boolean;
  sid?: string;
  status?: number;
  notConfigured?: boolean;
  error?: string;
}> {
  const accountSid = params.credentials?.accountSid || env.TWILIO_ACCOUNT_SID;
  const authToken = params.credentials?.authToken || env.TWILIO_AUTH_TOKEN;
  const fromNumber = params.credentials?.phoneNumber || env.TWILIO_PHONE_NUMBER;
  if (!accountSid || !authToken || !fromNumber) return { ok: false, notConfigured: true };
  const form = new URLSearchParams({ To: params.to, From: fromNumber, Body: params.body });
  if (params.mediaUrl) form.set('MediaUrl', params.mediaUrl);
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
      ...(params.timeoutMs ? { signal: AbortSignal.timeout(params.timeoutMs) } : {}),
    }
  );
  if (!response.ok) return { ok: false, status: response.status, error: await response.text() };
  const data = (await response.json()) as { sid?: string };
  return { ok: true, sid: data.sid };
}

/** Initiates an outbound call via Twilio's Calls REST endpoint (official Twilio gateway). */
async function postTwilioRestCall(
  params: {
    to: string;
    twiml?: string;
    url?: string;
    extraParams?: Record<string, string | string[]>;
    timeoutMs?: number;
    credentials?: TwilioRestCredentials;
  },
  env: Record<string, string | undefined> = process.env
): Promise<{
  ok: boolean;
  sid?: string;
  status?: number;
  notConfigured?: boolean;
  error?: string;
}> {
  const accountSid = params.credentials?.accountSid || env.TWILIO_ACCOUNT_SID;
  const authToken = params.credentials?.authToken || env.TWILIO_AUTH_TOKEN;
  const fromNumber = params.credentials?.phoneNumber || env.TWILIO_PHONE_NUMBER;
  if (!accountSid || !authToken || !fromNumber) return { ok: false, notConfigured: true };
  const form = new URLSearchParams({ To: params.to, From: fromNumber });
  if (params.twiml) form.set('Twiml', params.twiml);
  if (params.url) form.set('Url', params.url);
  for (const [k, v] of Object.entries(params.extraParams ?? {})) {
    if (Array.isArray(v)) {
      for (const item of v) form.append(k, item);
    } else {
      form.set(k, v);
    }
  }
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form,
      ...(params.timeoutMs ? { signal: AbortSignal.timeout(params.timeoutMs) } : {}),
    }
  );
  if (!response.ok) return { ok: false, status: response.status, error: await response.text() };
  const data = (await response.json()) as { sid?: string };
  return { ok: true, sid: data.sid };
}

/** Updates an existing Twilio call status (e.g. hanging up a conference leg). */
async function updateTwilioRestCallStatus(
  params: {
    callSid: string;
    status: 'completed' | 'canceled';
    credentials?: Pick<TwilioRestCredentials, 'accountSid' | 'authToken'>;
  },
  env: Record<string, string | undefined> = process.env
): Promise<{ ok: boolean; status?: number; notConfigured?: boolean; error?: string }> {
  const accountSid = params.credentials?.accountSid || env.TWILIO_ACCOUNT_SID;
  const authToken = params.credentials?.authToken || env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) return { ok: false, notConfigured: true };
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Calls/${encodeURIComponent(params.callSid)}.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ Status: params.status }),
    }
  );
  if (!response.ok) return { ok: false, status: response.status, error: await response.text() };
  return { ok: true };
}

export interface TwilioGateContext {
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly safety?: ActionSafetyState;
  readonly env?: Env;
}

export interface TwilioGateResult {
  ok: boolean;
  sid?: string;
  status?: number;
  notConfigured?: boolean;
  blocked?: boolean;
  error?: string;
}

const DEFAULT_TWILIO_SAFETY: ActionSafetyState = { speakerVerified: true, actorKind: 'owner' };

async function runGatedTwilio(
  toolId: string,
  userId: string,
  args: Readonly<Record<string, unknown>>,
  credentials: TwilioRestCredentials | undefined,
  execute: (env: Env) => Promise<TwilioGateResult>,
  gate?: TwilioGateContext
): Promise<TwilioGateResult> {
  const env = gate?.env ?? process.env;
  const hasCreds = Boolean(
    (credentials?.accountSid || env.TWILIO_ACCOUNT_SID) &&
    (credentials?.authToken || env.TWILIO_AUTH_TOKEN) &&
    (credentials?.phoneNumber || env.TWILIO_PHONE_NUMBER)
  );
  if (!hasCreds) return { ok: false, notConfigured: true };
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: gate?.toolId ?? toolId,
      userId: userId || 'system',
      args,
      confirmed: gate?.confirmed ?? true,
      safety: gate?.safety ?? DEFAULT_TWILIO_SAFETY,
      env,
    },
    () => execute(env)
  );
  if (!bridged.delegated) return execute(env);
  if (bridged.executed) return bridged.value as TwilioGateResult;
  return { ok: false, blocked: true, error: bridged.refusal ?? 'Blocked by ActionGate' };
}

/** Routes Twilio SMS/MMS REST sends through UnifiedActionGate and the official twilio-sms owner. */
export const sendGatedTwilioMessage = (
  params: {
    to: string;
    body: string;
    mediaUrl?: string;
    timeoutMs?: number;
    credentials?: TwilioRestCredentials;
    userId: string;
  },
  gate?: TwilioGateContext
): Promise<TwilioGateResult> =>
  runGatedTwilio(
    params.mediaUrl ? 'sendVoiceMessage' : 'sendTextMessage',
    params.userId,
    { hasRecipient: Boolean(params.to), hasMedia: Boolean(params.mediaUrl) },
    params.credentials,
    (env) => postTwilioRestMessage(params, env),
    gate
  );

/** Routes Twilio outbound Calls.json REST requests through UnifiedActionGate. */
export const initiateGatedTwilioCall = (
  params: {
    to: string;
    twiml?: string;
    url?: string;
    extraParams?: Record<string, string | string[]>;
    timeoutMs?: number;
    credentials?: TwilioRestCredentials;
    userId: string;
  },
  gate?: TwilioGateContext
): Promise<TwilioGateResult> =>
  runGatedTwilio(
    'makePhoneCall',
    params.userId,
    {
      hasRecipient: Boolean(params.to),
      hasTwiml: Boolean(params.twiml),
      hasUrl: Boolean(params.url),
    },
    params.credentials,
    (env) => postTwilioRestCall(params, env),
    gate
  );

/** Ends an active Twilio call leg via the official Twilio gateway. */
export const endGatedTwilioCall = (
  params: {
    callSid: string;
    credentials?: Pick<TwilioRestCredentials, 'accountSid' | 'authToken'>;
  },
  env?: Env
): Promise<{ ok: boolean; status?: number; notConfigured?: boolean; error?: string }> =>
  updateTwilioRestCallStatus({ ...params, status: 'completed' }, env ?? process.env);

export interface TwilioListedMessage {
  readonly sid: string;
  readonly from: string;
  readonly to: string;
  readonly body: string;
  readonly direction: string;
  readonly status: string;
  readonly dateSent?: Date;
  readonly dateCreated?: Date;
}

/** Lists Twilio messages strictly scoped to `ownerPhone` (to or from). Returns null if Twilio is unconfigured. */
export async function listTwilioMessagesForPhone(
  ownerPhone: string,
  options: { limit?: number; daysBack?: number } = {}
): Promise<TwilioListedMessage[] | null> {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    log.warn('Twilio not configured - SMS reading disabled');
    return null;
  }
  const client = await getTwilioClient();
  if (!client) return null;

  const { limit = 20, daysBack = 7 } = options;
  const dateSentAfter = new Date();
  dateSentAfter.setDate(dateSentAfter.getDate() - daysBack);
  const pageSize = Math.min(limit, 100);

  const [toOwner, fromOwner] = await Promise.all([
    client.messages.list({ to: ownerPhone, dateSentAfter, limit: pageSize }),
    client.messages.list({ from: ownerPhone, dateSentAfter, limit: pageSize }),
  ]);

  const seen = new Set<string>();
  const out: TwilioListedMessage[] = [];
  for (const msg of [...toOwner, ...fromOwner]) {
    if (msg.to !== ownerPhone && msg.from !== ownerPhone) continue;
    if (seen.has(msg.sid)) continue;
    seen.add(msg.sid);
    out.push({
      sid: msg.sid,
      from: msg.from || '',
      to: msg.to || '',
      body: msg.body || '',
      direction: msg.direction || '',
      status: msg.status || 'unknown',
      dateSent: msg.dateSent,
      dateCreated: msg.dateCreated,
    });
  }
  return out;
}

export default {
  sendSMS,
  sendVerificationCode,
  sendAppointmentReminder,
  sendCheckIn,
  isTwilioConfigured,
};
