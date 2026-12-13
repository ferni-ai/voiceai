/**
 * RCS Business Messaging Channel Adapter
 *
 * Normalizes inbound RCS webhooks with mandatory untrusted taint tagging and
 * SHA-256 sender hashing, and constructs approval-gated outbound payloads and
 * rich suggestion cards for 1-tap confirmation.
 *
 * @module services/messaging/rcs-adapter
 */

import { createLogger } from '../../utils/safe-logger.js';
import { hashChannelSender, type TaintedChannelMessage } from './whatsapp-adapter.js';

const log = createLogger({ module: 'rcs-adapter' });

const MAX_MESSAGE_CHARS = 2_000;

export interface RcsApprovalCard {
  readonly channel: 'rcs';
  readonly type: 'rich_card';
  readonly actionId: string;
  readonly payloadHash: string;
  readonly title: 'Confirm action';
  readonly description: string;
  readonly suggestions: readonly [
    { readonly reply: { readonly text: 'Approve'; readonly postbackData: string } },
    { readonly reply: { readonly text: 'Decline'; readonly postbackData: string } },
  ];
}

export interface RcsOutboundPayload {
  readonly channel: 'rcs';
  readonly recipientUri: string;
  readonly contentMessage: { readonly text: string };
  readonly approvalProofHash: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeRcsText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length && out.length < MAX_MESSAGE_CHARS; i += 1) {
    const code = raw.charCodeAt(i);
    if ((code >= 0x20 && code !== 0x7f) || code === 0x09 || code === 0x0a || code === 0x0d) {
      out += raw[i];
    }
  }
  return out.trim();
}

export function parseRcsInbound(
  payload: unknown
):
  | { readonly ok: true; readonly message: TaintedChannelMessage }
  | { readonly ok: false; readonly code: string; readonly reason: string } {
  if (!isPlainRecord(payload)) {
    return {
      ok: false,
      code: 'invalid_rcs_payload',
      reason: 'RCS webhook payload must be an object',
    };
  }
  const messageId = typeof payload.messageId === 'string' ? payload.messageId.trim() : '';
  const senderPhoneNumber =
    typeof payload.senderPhoneNumber === 'string' ? payload.senderPhoneNumber.trim() : '';
  const text = typeof payload.text === 'string' ? sanitizeRcsText(payload.text) : '';
  const sendTime =
    typeof payload.sendTime === 'string' ? payload.sendTime : new Date().toISOString();

  if (!messageId || !senderPhoneNumber || !text) {
    log.warn(
      { channel: 'rcs', code: 'missing_required_fields' },
      'Rejected incomplete RCS inbound payload'
    );
    return {
      ok: false,
      code: 'missing_required_fields',
      reason: 'RCS payload requires messageId, senderPhoneNumber, and text',
    };
  }
  if (Number.isNaN(Date.parse(sendTime))) {
    return {
      ok: false,
      code: 'invalid_timestamp',
      reason: 'RCS sendTime must be valid ISO timestamp',
    };
  }

  const senderHash = hashChannelSender(senderPhoneNumber);
  const postbackActionId =
    typeof payload.postbackData === 'string' && payload.postbackData.trim().length > 0
      ? payload.postbackData.trim().slice(0, 128)
      : undefined;

  log.info(
    { channel: 'rcs', messageId, senderHashPrefix: senderHash.slice(0, 32), tainted: true },
    'Normalized inbound RCS message with untrusted taint tag'
  );

  return {
    ok: true,
    message: {
      channel: 'rcs',
      messageId,
      senderHash,
      receivedAtIso: sendTime,
      text,
      ...(postbackActionId ? { postbackActionId } : {}),
      tainted: true,
      trustLevel: 'untrusted_external',
      allowDirectMutatingTools: false,
    },
  };
}

export function formatRcsApprovalCard(
  actionId: string,
  summary: string,
  payloadHash: string
): RcsApprovalCard {
  return {
    channel: 'rcs',
    type: 'rich_card',
    actionId,
    payloadHash,
    title: 'Confirm action',
    description: summary.trim().slice(0, 240),
    suggestions: [
      { reply: { text: 'Approve', postbackData: `approve:${actionId}` } },
      { reply: { text: 'Decline', postbackData: `decline:${actionId}` } },
    ],
  };
}

export function buildRcsOutboundPayload(
  recipientUri: string,
  text: string,
  verifiedApprovalHash: string
): RcsOutboundPayload {
  if (!verifiedApprovalHash || verifiedApprovalHash.length < 32) {
    throw new Error('RCS outbound send blocked: missing verified approval hash');
  }
  return {
    channel: 'rcs',
    recipientUri: recipientUri.trim(),
    contentMessage: { text: sanitizeRcsText(text) },
    approvalProofHash: verifiedApprovalHash,
  };
}
