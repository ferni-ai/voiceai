/**
 * Server-side Firestore approval verification and linked Jira site lookup
 * for Ambient Surfaces guarded messaging and workplace write routes.
 *
 * Approvals are created, approved, and transactionally consumed once through
 * the existing `pending_actions` store (`services/approvals/pending-actions.ts`).
 * The stored payload holds human-readable fields (`tool`, `channel`, `actionKind`,
 * `recipient`, `recipientHash`, `text`, `params`) and NEVER hashes `actionId` (the random
 * `pending_actions` doc id chosen at creation), so a created approval can be
 * displayed verbatim to the owner and matched deterministically on dispatch.
 *
 * @module servers/api/routes/ambient-approvals
 */

import { createHash } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import {
  APPROVAL_USE_MS,
  consumePageApproval,
  type ActionPayload,
} from '../../../services/approvals/pending-actions.js';
import type {
  GuardedMessagingActionRequest,
  MessagingApprovalProof,
} from '../../../services/messaging/unified-bus.js';
import { hashChannelSender } from '../../../services/messaging/whatsapp-adapter.js';
import type { WorkplaceApprovalScope } from '../../../services/workplace/actions.js';
import { getDb } from '../../../utils/safe-firestore.js';

const MAX_STORED_TEXT = 900;
const SAFE_DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

/**
 * Builds the flat, readable `pending_actions` payload for a `send_message`
 * approval. Deliberately excludes `actionId` (the lookup key chosen at creation).
 * When a field exceeds Firestore's 1,000-char value cap, a full-content SHA-256
 * digest is included so bytes beyond the display preview remain bound.
 */
function buildMessagingApprovalPayload(
  request: Omit<GuardedMessagingActionRequest, 'actionId'>
): ActionPayload {
  const recipient = request.recipient ?? '';
  const recipientHash = recipient ? hashChannelSender(recipient) : '';
  const fullText = request.messageText ?? request.summary ?? '';
  const fullParams = stableStringify(request.parameters ?? {});
  return {
    tool: request.toolName,
    channel: request.channel,
    actionKind: request.actionKind,
    // Shown to the owner as entered; recipientHash keeps the full value bound.
    recipient: recipient.slice(0, MAX_STORED_TEXT),
    recipientHash,
    text: fullText.slice(0, MAX_STORED_TEXT),
    ...(fullText.length > MAX_STORED_TEXT ? { textSha256: sha256Hex(fullText) } : {}),
    params: fullParams.slice(0, MAX_STORED_TEXT),
    ...(fullParams.length > MAX_STORED_TEXT ? { paramsSha256: sha256Hex(fullParams) } : {}),
  };
}

/**
 * Builds the flat, readable `pending_actions` payload for a `workplace_action`
 * approval, binding provider, target, title, and body text.
 */
function buildWorkplaceApprovalPayload(scope: WorkplaceApprovalScope): ActionPayload {
  return {
    provider: scope.provider,
    target: scope.target.slice(0, MAX_STORED_TEXT),
    ...(scope.target.length > MAX_STORED_TEXT ? { targetSha256: sha256Hex(scope.target) } : {}),
    ...(scope.title
      ? {
          title: scope.title.slice(0, MAX_STORED_TEXT),
          ...(scope.title.length > MAX_STORED_TEXT ? { titleSha256: sha256Hex(scope.title) } : {}),
        }
      : {}),
    text: scope.body.slice(0, MAX_STORED_TEXT),
    ...(scope.body.length > MAX_STORED_TEXT ? { textSha256: sha256Hex(scope.body) } : {}),
  };
}

export interface AmbientSurfacesDeps {
  readonly verifyMessagingApproval?: (
    userId: string,
    request: GuardedMessagingActionRequest,
    expectedHash: string
  ) => Promise<MessagingApprovalProof | null>;
  readonly verifyWorkplaceApproval?: (
    userId: string,
    approvalId: string,
    scope: WorkplaceApprovalScope
  ) => Promise<boolean>;
  readonly resolveLinkedJiraHost?: (userId: string) => Promise<string | undefined>;
}

export async function verifyServerMessagingApproval(
  userId: string,
  request: GuardedMessagingActionRequest,
  expectedHash: string,
  db: Firestore | null = getDb()
): Promise<MessagingApprovalProof | null> {
  if (!userId || !request.actionId || !expectedHash) return null;
  const now = Date.now();
  const payload = buildMessagingApprovalPayload(request);
  const consumed = await consumePageApproval(
    request.actionId,
    userId,
    'send_message',
    payload,
    now,
    db
  );
  if (!consumed) return null;
  return {
    actionId: request.actionId,
    payloadHash: expectedHash,
    approved: true,
    approvedByUserId: userId,
    expiresAtIso: new Date(now + APPROVAL_USE_MS).toISOString(),
  };
}

export async function verifyServerWorkplaceApproval(
  userId: string,
  approvalId: string,
  scope: WorkplaceApprovalScope,
  db: Firestore | null = getDb()
): Promise<boolean> {
  if (!userId || !approvalId || !scope.provider || !scope.target || !scope.body) return false;
  return consumePageApproval(
    approvalId,
    userId,
    'workplace_action',
    buildWorkplaceApprovalPayload(scope),
    Date.now(),
    db
  );
}

export async function resolveServerLinkedJiraHost(userId: string): Promise<string | undefined> {
  const db = getDb();
  if (!db || !SAFE_DOC_ID_RE.test(userId)) return undefined;
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('oauth_tokens')
    .doc('jira')
    .get();
  const data = snap.data() as Record<string, unknown> | undefined;
  const site = typeof data?.siteHost === 'string' ? data.siteHost : data?.cloudHost;
  return typeof site === 'string' && site.trim() ? site.trim() : undefined;
}
