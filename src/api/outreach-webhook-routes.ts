/**
 * Outreach Webhook Routes
 *
 * Handles incoming webhooks from:
 * - Twilio (SMS status, inbound SMS, call status)
 * - Push notification interactions
 *
 * No email event webhooks: email goes out through the ferni.ai Workspace mailbox
 * only (Seth, 2026-10-27, #2947), which has no delivery-event callback, and no
 * email carries an open pixel or tracked link.
 */

import { getLogger } from '../utils/safe-logger.js';
import {
  handleSMSStatusWebhook,
  handleInboundSMSWebhook,
  handleCallStatusWebhook,
  isSignedInboundSms,
} from '../services/outreach/webhooks/index.js';
import { handlePushInteraction } from '../services/outreach/delivery/push-notifications.js';
import { recordCheckinReply } from '../services/outreach/checkin-replies.js';
import { recordInboundSmsConsent } from '../services/messaging/consent.js';
import { inboundKeyword } from '../services/messaging/sms-keywords.js';
import { recordContactYes } from '../services/messaging/consent-grants.js';
import { recordHolderCode } from '../services/messaging/holder-verification.js';
import {
  smsCrisisReply,
  smsCrisisReplyFor,
  smsReplyTwiml,
  withCrisisReply,
} from '../services/outreach/sms-crisis-screen.js';
import {
  startHeldMinorLookup,
  withHeldMinorAiReminder,
} from '../services/outreach/sms-ai-reminder.js';
import { smsUnverifiedReply } from '../services/outreach/sms-reply/sms-unverified.js';
import { recordTextCrisis } from '../services/outreach/typed-crisis-record.js';
import type { IncomingMessage, ServerResponse } from 'http';
import { isSignedByTwilio, twilioSignedUrl } from './twilio-callback-signature.js';

const log = getLogger().child({ module: 'outreach-webhook-routes' });

// ============================================================================
// TYPES
// ============================================================================

interface ParsedRequest {
  body: Record<string, unknown>;
  rawBody: string;
}

// ============================================================================
// REQUEST PARSING
// ============================================================================

async function parseBody(req: IncomingMessage): Promise<ParsedRequest> {
  return new Promise((resolve, reject) => {
    let rawBody = '';
    req.on('data', (chunk: Buffer) => {
      rawBody += chunk.toString();
    });
    req.on('end', () => {
      try {
        const contentType = req.headers['content-type'] || '';

        if (contentType.includes('application/json')) {
          resolve({ body: JSON.parse(rawBody || '{}'), rawBody });
        } else if (contentType.includes('application/x-www-form-urlencoded')) {
          const params = new URLSearchParams(rawBody);
          const body: Record<string, string> = {};
          params.forEach((value, key) => {
            body[key] = value;
          });
          resolve({ body, rawBody });
        } else {
          resolve({ body: {}, rawBody });
        }
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function sendJSON(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

/** The public URL Twilio signed this request over; undefined makes the handler refuse it. */
function signedUrl(req: IncomingMessage, pathname: string, body: Record<string, unknown>) {
  return twilioSignedUrl(req, req.url || pathname, body as Record<string, string>) ?? undefined;
}

function sendTwiML(res: ServerResponse, twiml: string): void {
  res.writeHead(200, { 'Content-Type': 'application/xml' });
  res.end(twiml);
}

type InboundSms = Parameters<typeof handleInboundSMSWebhook>[0];

/**
 * One step after the crisis screen: a throw is logged (the step and the error's
 * class only, never a number or the words) and the text is still answered.
 */
async function afterScreen<T>(
  step: string,
  crisis: boolean,
  run: () => Promise<T>
): Promise<T | undefined> {
  try {
    return await run();
  } catch (error) {
    const errorClass = error instanceof Error ? error.name : typeof error;
    log.warn({ step, crisis, errorClass }, 'Inbound SMS step failed; the reply still goes out');
    return undefined;
  }
}

/**
 * The records a signed inbound text writes, each caught on its own (afterScreen).
 * MESSAGING_PIPELINE: STOP/START from any text lands in the one consent record. A crisis
 * text never grants consent (no START, resume or YES to the last ask); a STOP in it lands.
 * True when a check-in, contact YES or holder code record used the text (or a step threw).
 */
async function recordSignedInbound(
  body: Record<string, unknown>,
  text: string,
  crisisRead: boolean
): Promise<boolean> {
  const { From, Body, MessageSid } = body;
  const said = crisisRead ? inboundKeyword(text)?.kind : undefined;
  const checkin = await afterScreen('checkin', crisisRead, () =>
    recordCheckinReply(From, Body, MessageSid)
  );
  if (!crisisRead || said === 'opt-out' || said === 'maybe-opt-out') {
    await afterScreen('consent', crisisRead, () => recordInboundSmsConsent(From, Body));
  }
  // A YES to the last text, an ask.
  const yes = crisisRead
    ? null
    : await afterScreen('contactYes', false, () => recordContactYes(From, Body, MessageSid));
  const code = await afterScreen('holderCode', crisisRead, () => recordHolderCode(From, Body));
  // CRISIS_TYPED_RECORD: the crisis record a call keeps, once the reply is decided (bounded).
  if (crisisRead) await recordTextCrisis(String(From ?? ''));
  return checkin !== null || yes !== null || code !== false;
}

// ============================================================================
// ROUTE HANDLER
// ============================================================================

/**
 * Handle outreach webhook routes
 *
 * Routes:
 * - POST /api/outreach/webhooks/twilio/sms-status
 * - POST /api/outreach/webhooks/twilio/sms-inbound
 * - POST /api/outreach/webhooks/twilio/call-status
 * - POST /api/outreach/webhooks/twilio/conversational-call-status
 * - POST /api/outreach/webhooks/push/interaction
 */
export async function handleOutreachWebhookRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const method = req.method?.toUpperCase() || 'GET';
  const webhookPath = pathname.replace('/api/outreach/webhooks', '');

  log.debug({ method, path: webhookPath }, 'Webhook route');

  try {
    // ========================================================================
    // TWILIO WEBHOOKS
    // ========================================================================

    // Conversational call status (Twilio statusCallback from conversational-calls.ts):
    // retries, voicemail and completion for scheduled_calls
    if (webhookPath === '/twilio/conversational-call-status' && method === 'POST') {
      const { body } = await parseBody(req);
      const params = body as Record<string, string>;
      if (!isSignedByTwilio(req, req.url || pathname, params)) {
        log.warn({ path: webhookPath }, 'Missing or invalid Twilio signature');
        sendJSON(res, 403, { error: 'Invalid signature' });
        return true;
      }
      const { handleCallStatusUpdate } =
        await import('../services/outreach/conversational-calls.js');
      await handleCallStatusUpdate(
        params as unknown as Parameters<typeof handleCallStatusUpdate>[0]
      );
      sendJSON(res, 200, { success: true });
      return true;
    }

    // SMS Status Webhook
    if (webhookPath === '/twilio/sms-status' && method === 'POST') {
      const { body } = await parseBody(req);
      const signature = req.headers['x-twilio-signature'] as string;
      const fullUrl = signedUrl(req, pathname, body);

      const result = await handleSMSStatusWebhook(
        body as unknown as Parameters<typeof handleSMSStatusWebhook>[0],
        signature,
        fullUrl
      );

      if (result.twiml) {
        sendTwiML(res, result.twiml);
      } else {
        sendJSON(res, result.success ? 200 : 400, { success: result.success });
      }
      return true;
    }

    // Inbound SMS Webhook
    if (webhookPath === '/twilio/sms-inbound' && method === 'POST') {
      const { body } = await parseBody(req);
      const signature = req.headers['x-twilio-signature'] as string;
      const fullUrl = signedUrl(req, pathname, body);

      const payload = body as unknown as InboundSms;
      const text = String(body.Body ?? '');
      // SMS_CRISIS_SCREEN: only a signed text reaches the (paid) classifier. The
      // screen runs first and never rejects, so a crisis reply never waits on, or
      // is lost to, anything below: each later step is caught and the reply is sent.
      const signed = isSignedInboundSms(payload, signature, fullUrl);
      // The screen never rejects by contract; if it ever did, the text is still answered.
      const crisis = signed
        ? ((await afterScreen('screen', false, () => smsCrisisReply(text))) ?? null)
        : null;
      let twiml = crisis ? smsReplyTwiml(crisis) : undefined;
      // SB 243: the held-minor lookup runs beside the handler, not after it (2 s at most).
      const heldMinor = crisis ? startHeldMinorLookup(String(body.From ?? '')) : undefined;
      const result = await afterScreen('handler', !!crisis, () =>
        handleInboundSMSWebhook(payload, signature, fullUrl, { crisis: !!crisis })
      );
      if (result) twiml = result.twiml;
      // A "call me" text keeps its call; the one crisis text says so (Seth, 2026-11-06).
      // The handler's own TwiML only: `twiml` already holds the crisis reply when it threw.
      if (crisis) {
        const reply = withCrisisReply(result?.twiml, smsCrisisReplyFor(result, crisis), text);
        // SB 243: a held minor's crisis reply, whole and in order, then the AI reminder.
        const reminded = async () => withHeldMinorAiReminder(reply, await heldMinor);
        twiml = (await afterScreen('aiReminder', true, reminded)) ?? reply;
      }
      // SMS_REPLY: the reply's own crisis read counts too (no START or YES from that text).
      const read = !!crisis || result?.crisis === true;
      const used = signed && (await recordSignedInbound(body, text, read));
      // SMS_REPLY_UNVERIFIED: a stranger's text that no crisis read or record answered.
      if (signed && !used && !crisis && result?.unverified) {
        const from = String(body.From ?? '');
        const reply = await afterScreen('unverified', false, () => smsUnverifiedReply(from));
        if (reply) twiml = smsReplyTwiml(reply);
      }

      // Empty TwiML: no reply.
      sendTwiML(res, twiml ?? '<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
      return true;
    }

    // Call Status Webhook
    if (webhookPath === '/twilio/call-status' && method === 'POST') {
      const { body } = await parseBody(req);
      const signature = req.headers['x-twilio-signature'] as string;
      const fullUrl = signedUrl(req, pathname, body);

      const result = await handleCallStatusWebhook(
        body as unknown as Parameters<typeof handleCallStatusWebhook>[0],
        signature,
        fullUrl
      );

      if (result.twiml) {
        sendTwiML(res, result.twiml);
      } else {
        sendJSON(res, 200, { success: true });
      }
      return true;
    }

    // ========================================================================
    // PUSH NOTIFICATION WEBHOOKS
    // ========================================================================

    // Push Interaction
    if (webhookPath === '/push/interaction' && method === 'POST') {
      const { body } = await parseBody(req);
      const { messageId, interaction, actionId } = body as {
        messageId: string;
        interaction: 'opened' | 'actioned';
        actionId?: string;
      };

      if (messageId && interaction) {
        handlePushInteraction(messageId, interaction, actionId);
        sendJSON(res, 200, { success: true });
      } else {
        sendJSON(res, 400, { error: 'Missing messageId or interaction' });
      }
      return true;
    }

    // Route not found
    return false;
  } catch (error) {
    log.error({ error, path: webhookPath }, 'Webhook handler error');
    sendJSON(res, 500, { error: 'Internal server error' });
    return true;
  }
}

export default handleOutreachWebhookRoutes;
