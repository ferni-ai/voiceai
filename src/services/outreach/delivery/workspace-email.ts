/**
 * email-delivery's sender: hands the message to the app's email port
 * (services/email-transport, the ferni.ai Workspace mailbox), the only transport.
 *
 * Gmail always sends from its configured mailbox; the persona shows in the
 * display name.
 *
 * @module services/outreach/delivery/workspace-email
 */

import { getEmailSender } from '../../email-transport/index.js';
import { privateReplyAddress } from '../email-reply/reply-address.js';
import type { EmailDeliveryResult, EmailMessage } from './email-delivery.js';

export interface WorkspaceSendOptions {
  /** Persona display name, e.g. "Maya Santos". */
  personaName: string;
}

/** Never throws: the port reports failures (addresses already redacted) as `ok: false`. */
export async function sendViaWorkspace(
  message: EmailMessage,
  html: string,
  text: string,
  options: WorkspaceSendOptions
): Promise<EmailDeliveryResult> {
  const brandName = process.env.EMAIL_FROM_NAME?.trim() || 'Ferni';
  const replyAddress = await privateReplyAddress(message.to, message);
  const sent = await getEmailSender().send({
    to: message.to,
    toName: message.toName,
    subject: message.subject,
    html,
    text,
    fromName: `${options.personaName} from ${brandName}`,
    replyTo: replyAddress ?? (process.env.EMAIL_REPLY_TO?.trim() || undefined),
    kind: 'transactional',
    attachments: message.attachments,
    tags: message.tags,
    metadata: {
      userId: message.userId,
      outreachId: message.outreachId,
      personaId: message.personaId,
    },
  });
  if (!sent.ok) {
    return {
      success: false,
      status: sent.status !== undefined ? String(sent.status) : undefined,
      error: sent.error || `${sent.provider} send failed`,
    };
  }
  return { success: true, messageId: sent.messageId || `gm-${Date.now()}`, status: 'sent' };
}
