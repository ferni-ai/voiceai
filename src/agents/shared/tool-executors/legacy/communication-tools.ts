/**
 * Legacy fallback communication tools (voice MMS, SMS, email, draft/analyze).
 *
 * @module agents/shared/tool-executors/legacy/communication-tools
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { rawSendRetired } from '../../../../services/messaging/consent-reach.js';
import { sendGatedTwilioMessage } from '../../../../services/outreach/delivery/index.js';
import type { ToolExecutionContext } from '../types.js';
import { handled, type DirectSendHoldCheck, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

async function sendVoiceMessage(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  checkHold: DirectSendHoldCheck
): Promise<string> {
  const contactName = (args.contactName || args.contact || args.to) as string;
  const message = (args.message || args.text) as string;
  const persona = (args.persona as string) || 'ferni';

  if (!contactName) return 'Who would you like me to send a voice message to?';
  if (!message) return `What would you like me to say to ${contactName}?`;

  log.info({ persona, userId: ctx.userId }, '🎤 Voice message requested');
  if (!ctx.userId) return 'I need to know who you are to send voice messages.';

  try {
    const { isVoiceSynthesisAvailable, generateVoiceMessage } =
      await import('../../../../services/outreach/voice-synthesis.js');
    if (!isVoiceSynthesisAvailable()) {
      log.warn('Voice synthesis not configured');
      return "Voice messages aren't set up yet. Would you like me to send a text instead?";
    }

    const { searchContacts } =
      await import('../../../../services/contacts/contact-relationship-service.js');
    const matches = await searchContacts(ctx.userId, contactName);
    if (matches.length === 0) {
      return `I don't have ${contactName} in your contacts. Would you like to add them first?`;
    }

    const contact = matches[0];
    if (!contact.phone) {
      return `${contact.name} doesn't have a phone number saved. Voice messages need a phone number.`;
    }
    const heldReply = await checkHold(contact.phone, ctx.userId);
    if (heldReply) return heldReply;

    log.info({ persona, messageLength: message.length }, '🎤 Generating voice message');
    const voiceMessage = await generateVoiceMessage({
      text: message,
      personaId: persona,
      userId: ctx.userId,
    });
    if (!voiceMessage) {
      return 'Had trouble generating the voice message. Want me to try again or send a text instead?';
    }

    const retired = rawSendRetired();
    if (retired) return retired;
    const mmsRes = await sendGatedTwilioMessage({
      to: contact.phone,
      body: `🎤 Voice message from ${persona === 'ferni' ? 'Ferni' : persona}`,
      mediaUrl: voiceMessage.audioUrl,
      userId: ctx.userId,
    });
    if (mmsRes.notConfigured) {
      log.warn('Twilio not configured for MMS');
      return `Voice message ready! Here's the preview: ${voiceMessage.audioUrl}\n\nBut I can't send it yet - messaging isn't fully configured.`;
    }
    if (!mmsRes.ok) {
      if (mmsRes.blocked && mmsRes.error) return mmsRes.error;
      log.error({ status: mmsRes.status }, '📱 MMS send failed');
      return `I generated the voice message but had trouble sending it. ${voiceMessage.audioUrl}`;
    }
    log.info({ sid: mmsRes.sid, hasRecipient: true }, '📱 Voice message sent via MMS');
    return `I sent a voice message to ${contact.name}. They'll receive it as an audio message.`;
  } catch (err) {
    log.error({ error: String(err) }, '🎤 Voice message failed');
    return `Something went wrong sending the voice message. ${String(err)}`;
  }
}

async function sendTextMessage(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  checkHold: DirectSendHoldCheck
): Promise<string> {
  const contactName = (args.contactName || args.contact || args.recipient || args.to) as string;
  const message = (args.message || args.text || args.body) as string;

  if (!contactName) return 'Who would you like me to send a text to?';
  if (!message) return `What would you like me to say to ${contactName}?`;

  log.info({ userId: ctx.userId }, '📱 Text message requested');
  if (!ctx.userId) return 'I need to know who you are to send messages.';

  try {
    const { searchContacts } =
      await import('../../../../services/contacts/contact-relationship-service.js');
    const matches = await searchContacts(ctx.userId, contactName);
    if (matches.length === 0) {
      return `I don't have ${contactName} in your contacts. Would you like to add them first?`;
    }

    const contact = matches[0];
    if (!contact.phone) {
      return `${contact.name} doesn't have a phone number saved. Text messages need a phone number.`;
    }
    const heldReply = await checkHold(contact.phone, ctx.userId);
    if (heldReply) return heldReply;

    const retired = rawSendRetired();
    if (retired) return retired;
    const smsRes = await sendGatedTwilioMessage({
      to: contact.phone,
      body: message,
      userId: ctx.userId,
    });
    if (smsRes.notConfigured) {
      log.warn('Twilio not configured for SMS');
      return `I'd send "${message}" to ${contact.name}, but messaging isn't set up yet. Want me to help you draft it for copy-paste?`;
    }
    if (!smsRes.ok) {
      if (smsRes.blocked && smsRes.error) return smsRes.error;
      log.error({ status: smsRes.status }, '📱 SMS send failed');
      return `Couldn't send the text to ${contact.name}. Want me to try again?`;
    }
    log.info({ sid: smsRes.sid, hasRecipient: true }, '📱 SMS sent');
    return `I sent your message to ${contact.name}.`;
  } catch (err) {
    log.error({ error: String(err) }, '📱 Text message failed');
    return `Something went wrong sending the text. ${String(err)}`;
  }
}

async function sendEmailMessage(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const contactName = (args.contactName || args.contact || args.recipient || args.to) as string;
  const subject = (args.subject || args.title) as string;
  const message = (args.message || args.body || args.text) as string;

  if (!contactName) return 'Who would you like me to email?';
  if (!message) return `What would you like me to say to ${contactName}?`;

  log.info({ userId: ctx.userId }, '📧 Email requested');
  if (!ctx.userId) return 'I need to know who you are to send emails.';

  try {
    const { searchContacts } =
      await import('../../../../services/contacts/contact-relationship-service.js');
    const matches = await searchContacts(ctx.userId, contactName);
    if (matches.length === 0) {
      return `I don't have ${contactName} in your contacts. Would you like to add them first?`;
    }

    const contact = matches[0];
    if (!contact.email) {
      return `${contact.name} doesn't have an email address saved. Would you like to add one?`;
    }

    const { sendEmail } = await import('../../../../services/communication-service.js');
    const result = await sendEmail(
      contact.email,
      subject || `Message from your friend`,
      message,
      false
    );
    log.info({ hasRecipient: true, resultLength: result.length }, '📧 Email sent');
    return `I sent your email to ${contact.name}.`;
  } catch (err) {
    log.error({ error: String(err) }, '📧 Email failed');
    if (String(err).includes('not configured')) {
      return `I'd email "${message}" to ${contactName}, but email isn't set up yet. Want me to help you draft it?`;
    }
    return `Something went wrong sending the email. ${String(err)}`;
  }
}

export async function handleLegacyCommunicationTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  checkHold: DirectSendHoldCheck
): Promise<LegacyDispatchResult> {
  if (fnLower === 'sendvoicemessage') return handled(await sendVoiceMessage(args, ctx, checkHold));
  if (fnLower === 'sendmessage' || fnLower === 'sendtext' || fnLower === 'sendsms') {
    return handled(await sendTextMessage(args, ctx, checkHold));
  }
  if (fnLower === 'sendemail') return handled(await sendEmailMessage(args, ctx));

  if (fnLower === 'draftmessage') {
    const situation = args.situation as string;
    log.info({ situation }, '✍️ Draft message requested');
    return handled(
      situation
        ? `Let's draft a message for that situation. Who are you writing to, and what's the main thing you want to convey?`
        : "I'd be happy to help you draft a message. What's the situation?"
    );
  }

  if (fnLower === 'analyzemessage') {
    const message = args.message as string;
    log.info({ hasMessage: !!message }, '🔍 Analyze message requested');
    return handled(
      message
        ? "Let's look at this together. What's your main concern - the tone, the clarity, or how it might be received?"
        : 'I can help analyze a message. What did you receive or want to send?'
    );
  }

  return null;
}
