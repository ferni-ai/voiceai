/**
 * Server-side Firestore approval verification and linked Jira site lookup
 * for Ambient Surfaces guarded messaging and workplace write routes.
 *
 * Approvals are created, approved, and transactionally consumed once through
 * the existing `pending_actions` store (`services/approvals/pending-actions.ts`)
 * rather than trusting request fields or maintaining a duplicate schema.
 *
 * @module servers/api/routes/ambient-approvals
 */

import type { Firestore } from '@google-cloud/firestore';
import {
  APPROVAL_USE_MS,
  consumePageApproval,
} from '../../../services/approvals/pending-actions.js';
import type { MessagingApprovalProof } from '../../../services/messaging/unified-bus.js';
import { getDb } from '../../../utils/safe-firestore.js';

export interface AmbientSurfacesDeps {
  readonly verifyMessagingApproval?: (
    userId: string,
    actionId: string,
    expectedHash: string
  ) => Promise<MessagingApprovalProof | null>;
  readonly verifyWorkplaceApproval?: (
    userId: string,
    approvalId: string,
    scope: { readonly provider: 'slack' | 'github' | 'linear'; readonly target: string }
  ) => Promise<boolean>;
  readonly resolveLinkedJiraHost?: (userId: string) => Promise<string | undefined>;
}

export async function verifyServerMessagingApproval(
  userId: string,
  actionId: string,
  expectedHash: string,
  db: Firestore | null = getDb()
): Promise<MessagingApprovalProof | null> {
  if (!userId || !actionId || !expectedHash) return null;
  const now = Date.now();
  const consumed = await consumePageApproval(
    actionId,
    userId,
    'send_message',
    { payloadHash: expectedHash },
    now,
    db
  );
  if (!consumed) return null;
  return {
    actionId,
    payloadHash: expectedHash,
    approved: true,
    approvedByUserId: userId,
    expiresAtIso: new Date(now + APPROVAL_USE_MS).toISOString(),
  };
}

export async function verifyServerWorkplaceApproval(
  userId: string,
  approvalId: string,
  scope: { readonly provider: 'slack' | 'github' | 'linear'; readonly target: string },
  db: Firestore | null = getDb()
): Promise<boolean> {
  if (!userId || !approvalId || !scope.provider || !scope.target) return false;
  return consumePageApproval(
    approvalId,
    userId,
    'workplace_action',
    { provider: scope.provider, target: scope.target },
    Date.now(),
    db
  );
}

export async function resolveServerLinkedJiraHost(userId: string): Promise<string | undefined> {
  const db = getDb();
  if (!db || !userId) return undefined;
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
