/**
 * WhatsApp Business Channel Adapter
 *
 * Normalizes inbound WhatsApp Business webhooks with mandatory untrusted taint
 * tagging and SHA-256 sender hashing, and constructs approval-gated outbound
 * payloads and 1-tap interactive approval cards.
 *
 * @module services/messaging/whatsapp-adapter
 */

import { createHash, createHmac, timingSafeEqual } from 'crypto';

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'whatsapp-adapter' });

const MAX_MESSAGE_CHARS = 2_000;

export interface TaintedChannelMessage {
  readonly channel: 'whatsapp' | 'rcs';
  readonly messageId: string;
  readonly senderHash: string;
  readonly receivedAtIso: string;
  readonly text: string;
  readonly postbackActionId?: string;
  readonly tainted: true;
  readonly trustLevel: 'untrusted_external';
  readonly allowDirectMutatingTools: false;
}

export interface WhatsAppApprovalCard {
  readonly channel: 'whatsapp';
  readonly type: 'interactive';
  readonly actionId: string;
  readonly payloadHash: string;
  readonly bodyText: string;
  readonly buttons: readonly [
    { readonly id: string; readonly title: 'Approve' },
    { readonly id: string; readonly title: 'Decline' },
  ];
}

export interface WhatsAppOutboundPayload {
  readonly messaging_product: 'whatsapp';
  readonly to: string;
  readonly type: 'text';
  readonly text: { readonly body: string };
  readonly approvalProofHash: string;
}

export function hashChannelSender(rawIdentity: string): string {
  const normalized = rawIdentity.trim().toLowerCase();
  const digest = createHash('sha256').update(normalized).digest('hex');
  return `urn:ferni:msg:sha256:${digest}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeInboundText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length && out.length < MAX_MESSAGE_CHARS; i += 1) {
    const code = raw.charCodeAt(i);
    if ((code >= 0x20 && code !== 0x7f) || code === 0x09 || code === 0x0a || code === 0x0d) {
      out += raw[i];
    }
  }
  return out.trim();
}

function extractMetaMessage(payload: Record<string, unknown>): Record<string, unknown> | null {
  const entry = Array.isArray(payload.entry) ? payload.entry[0] : null;
  if (!isPlainRecord(entry)) return null;
  const change = Array.isArray(entry.changes) ? entry.changes[0] : null;
  if (!isPlainRecord(change) || !isPlainRecord(change.value)) return null;
  const msg = Array.isArray(change.value.messages) ? change.value.messages[0] : null;
  if (!isPlainRecord(msg)) return null;
  const textObj = isPlainRecord(msg.text) ? msg.text : null;
  const interactive = isPlainRecord(msg.interactive) ? msg.interactive : null;
  const btnReply =
    interactive && isPlainRecord(interactive.button_reply) ? interactive.button_reply : null;
  const tsSec = typeof msg.timestamp === 'string' ? Number(msg.timestamp) : NaN;
  return {
    messageId: typeof msg.id === 'string' ? msg.id : '',
    from: typeof msg.from === 'string' ? msg.from : '',
    body:
      typeof textObj?.body === 'string'
        ? textObj.body
        : typeof btnReply?.title === 'string'
          ? btnReply.title
          : '',
    receivedAtIso: Number.isFinite(tsSec)
      ? new Date(tsSec * 1000).toISOString()
      : new Date().toISOString(),
    ...(typeof btnReply?.id === 'string' ? { interactiveReplyId: btnReply.id } : {}),
  };
}

/** Verifies Meta Cloud API `X-Hub-Signature-256: sha256=<hex>` in constant time. */
export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const provided = trimmed.slice('sha256='.length);
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

export function parseWhatsAppInbound(
  payload: unknown
):
  | { readonly ok: true; readonly message: TaintedChannelMessage }
  | { readonly ok: false; readonly code: string; readonly reason: string } {
  if (!isPlainRecord(payload)) {
    return {
      ok: false,
      code: 'invalid_whatsapp_payload',
      reason: 'WhatsApp webhook payload must be an object',
    };
  }
  const source = extractMetaMessage(payload) ?? payload;
  const messageId = typeof source.messageId === 'string' ? source.messageId.trim() : '';
  const from = typeof source.from === 'string' ? source.from.trim() : '';
  const body = typeof source.body === 'string' ? sanitizeInboundText(source.body) : '';
  const timestampRaw =
    typeof source.receivedAtIso === 'string' ? source.receivedAtIso : new Date().toISOString();

  if (!messageId || !from || !body) {
    log.warn(
      { channel: 'whatsapp', code: 'missing_required_fields' },
      'Rejected incomplete WhatsApp inbound payload'
    );
    return {
      ok: false,
      code: 'missing_required_fields',
      reason: 'WhatsApp payload requires messageId, from, and body',
    };
  }
  if (Number.isNaN(Date.parse(timestampRaw))) {
    return {
      ok: false,
      code: 'invalid_timestamp',
      reason: 'WhatsApp receivedAtIso must be valid ISO timestamp',
    };
  }

  const senderHash = hashChannelSender(from);
  const postbackActionId =
    typeof source.interactiveReplyId === 'string' && source.interactiveReplyId.trim().length > 0
      ? source.interactiveReplyId.trim().slice(0, 128)
      : undefined;

  log.info(
    { channel: 'whatsapp', messageId, senderHashPrefix: senderHash.slice(0, 32), tainted: true },
    'Normalized inbound WhatsApp message with untrusted taint tag'
  );

  return {
    ok: true,
    message: {
      channel: 'whatsapp',
      messageId,
      senderHash,
      receivedAtIso: timestampRaw,
      text: body,
      ...(postbackActionId ? { postbackActionId } : {}),
      tainted: true,
      trustLevel: 'untrusted_external',
      allowDirectMutatingTools: false,
    },
  };
}

export function formatWhatsAppApprovalCard(
  actionId: string,
  summary: string,
  payloadHash: string
): WhatsAppApprovalCard {
  return {
    channel: 'whatsapp',
    type: 'interactive',
    actionId,
    payloadHash,
    bodyText: `Please confirm before I proceed: ${summary.trim().slice(0, 240)}`,
    buttons: [
      { id: `approve:${actionId}`, title: 'Approve' },
      { id: `decline:${actionId}`, title: 'Decline' },
    ],
  };
}

export function buildWhatsAppOutboundPayload(
  recipient: string,
  text: string,
  verifiedApprovalHash: string
): WhatsAppOutboundPayload {
  if (!verifiedApprovalHash || verifiedApprovalHash.length < 32) {
    throw new Error('WhatsApp outbound send blocked: missing verified approval hash');
  }
  return {
    messaging_product: 'whatsapp',
    to: recipient.trim(),
    type: 'text',
    text: { body: sanitizeInboundText(text) },
    approvalProofHash: verifiedApprovalHash,
  };
}
