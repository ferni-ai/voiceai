/**
 * Unified WhatsApp Business + RCS Messaging Bus
 *
 * Routes inbound WhatsApp and RCS messages with mandatory untrusted taint
 * tagging and enforces explicit payload-hash-bound approval gating on every
 * mutating action and outbound send (zero raw un-gated sends).
 *
 * @module services/messaging/unified-bus
 */

import { createHash } from 'crypto';

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  buildRcsOutboundPayload,
  formatRcsApprovalCard,
  parseRcsInbound,
  type RcsApprovalCard,
  type RcsOutboundPayload,
} from './rcs-adapter.js';
import {
  buildWhatsAppOutboundPayload,
  formatWhatsAppApprovalCard,
  hashChannelSender,
  parseWhatsAppInbound,
  type TaintedChannelMessage,
  type WhatsAppApprovalCard,
  type WhatsAppOutboundPayload,
} from './whatsapp-adapter.js';

const log = createLogger({ module: 'messaging-unified-bus' });

export type MessagingChannel = 'whatsapp' | 'rcs';
type ApprovalCard = WhatsAppApprovalCard | RcsApprovalCard;
type OutboundChannelEnvelope = WhatsAppOutboundPayload | RcsOutboundPayload;

export interface GuardedMessagingActionRequest {
  readonly actionId: string;
  readonly channel: MessagingChannel;
  readonly actionKind: 'outbound_send' | 'mutating_tool' | 'read_only_tool';
  readonly toolName: string;
  readonly summary: string;
  readonly recipient?: string;
  readonly messageText?: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly originTainted: boolean;
}

export interface MessagingApprovalProof {
  readonly actionId: string;
  readonly payloadHash: string;
  readonly approved: boolean;
  readonly approvedByUserId: string;
  readonly expiresAtIso: string;
}

export interface RouteInboundResult {
  readonly status: 'disabled' | 'routed' | 'rejected';
  readonly message?: TaintedChannelMessage;
  readonly code?: string;
  readonly reason?: string;
}

export interface GuardedDispatchResult {
  readonly status: 'disabled' | 'executed' | 'approval_required' | 'rejected_tainted_mutation';
  readonly executed: boolean;
  readonly payloadHash?: string;
  readonly approvalCard?: ApprovalCard;
  readonly outboundEnvelope?: OutboundChannelEnvelope;
  readonly code?: string;
  readonly reason?: string;
}

export interface GuardedActionExecutor {
  execute(
    request: GuardedMessagingActionRequest,
    envelope?: OutboundChannelEnvelope
  ): Promise<void>;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computeMessagingActionHash(request: GuardedMessagingActionRequest): string {
  const recipientHash = request.recipient ? hashChannelSender(request.recipient) : '';
  const canonical = stableStringify({
    actionId: request.actionId,
    channel: request.channel,
    actionKind: request.actionKind,
    toolName: request.toolName,
    recipientHash,
    messageText: request.messageText ?? '',
    parameters: request.parameters,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function routeInboundChannelMessage(
  channel: MessagingChannel,
  rawPayload: unknown,
  env: NodeJS.ProcessEnv = process.env
): RouteInboundResult {
  if (!flagOn('MESSAGING_WHATSAPP_RCS', env)) {
    return { status: 'disabled' };
  }
  const parsed =
    channel === 'whatsapp' ? parseWhatsAppInbound(rawPayload) : parseRcsInbound(rawPayload);
  if (!parsed.ok) {
    log.warn({ channel, code: parsed.code }, 'Rejected inbound messaging webhook');
    return { status: 'rejected', code: parsed.code, reason: parsed.reason };
  }
  log.info(
    { channel, messageId: parsed.message.messageId, tainted: parsed.message.tainted },
    'Routed tainted inbound channel message'
  );
  return { status: 'routed', message: parsed.message };
}

function isApprovalProofValid(
  request: GuardedMessagingActionRequest,
  payloadHash: string,
  proof: MessagingApprovalProof | null | undefined,
  now: Date
): boolean {
  if (!proof || proof.approved !== true) return false;
  if (proof.actionId !== request.actionId) return false;
  if (proof.payloadHash !== payloadHash) return false;
  if (proof.approvedByUserId.trim().length === 0) return false;
  const expiresMs = Date.parse(proof.expiresAtIso);
  if (Number.isNaN(expiresMs) || expiresMs <= now.getTime()) return false;
  return true;
}

function buildApprovalCard(
  request: GuardedMessagingActionRequest,
  payloadHash: string
): ApprovalCard {
  return request.channel === 'whatsapp'
    ? formatWhatsAppApprovalCard(request.actionId, request.summary, payloadHash)
    : formatRcsApprovalCard(request.actionId, request.summary, payloadHash);
}

export async function dispatchGuardedMessagingAction(
  request: GuardedMessagingActionRequest,
  approvalProof: MessagingApprovalProof | null | undefined,
  executor: GuardedActionExecutor,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env
): Promise<GuardedDispatchResult> {
  if (!flagOn('MESSAGING_WHATSAPP_RCS', env)) {
    return { status: 'disabled', executed: false };
  }

  const payloadHash = computeMessagingActionHash(request);
  const requiresApproval = request.actionKind !== 'read_only_tool';

  if (requiresApproval && !isApprovalProofValid(request, payloadHash, approvalProof, now)) {
    const status = request.originTainted ? 'rejected_tainted_mutation' : 'approval_required';
    const code = request.originTainted ? 'tainted_mutation_blocked' : 'explicit_approval_required';
    const approvalCard = buildApprovalCard(request, payloadHash);
    log.warn(
      {
        channel: request.channel,
        actionId: request.actionId,
        actionKind: request.actionKind,
        toolName: request.toolName,
        originTainted: request.originTainted,
        code,
      },
      'Blocked unapproved mutating messaging action and staged approval card'
    );
    return {
      status,
      executed: false,
      payloadHash,
      approvalCard,
      code,
      reason:
        'Explicit payload-hash-bound approval is required before executing mutating actions or sends',
    };
  }

  let outboundEnvelope: OutboundChannelEnvelope | undefined;
  if (request.actionKind === 'outbound_send') {
    if (!request.recipient || !request.messageText) {
      return {
        status: 'approval_required',
        executed: false,
        payloadHash,
        code: 'missing_outbound_fields',
        reason: 'Outbound send requires recipient and messageText',
      };
    }
    outboundEnvelope =
      request.channel === 'whatsapp'
        ? buildWhatsAppOutboundPayload(request.recipient, request.messageText, payloadHash)
        : buildRcsOutboundPayload(request.recipient, request.messageText, payloadHash);
  }

  await executor.execute(request, outboundEnvelope);
  log.info(
    {
      channel: request.channel,
      actionId: request.actionId,
      actionKind: request.actionKind,
      toolName: request.toolName,
      originTainted: request.originTainted,
    },
    'Executed approval-gated messaging action'
  );
  return {
    status: 'executed',
    executed: true,
    payloadHash,
    ...(outboundEnvelope ? { outboundEnvelope } : {}),
  };
}
