/**
 * Server-side Firestore approval verification and linked Jira site lookup
 * for Ambient Surfaces guarded messaging and workplace write routes.
 *
 * Approvals are bound to server-held `pending_actions` records (never trusted from
 * request body fields) and consumed once upon verification.
 *
 * @module servers/api/routes/ambient-approvals
 */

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
  expectedHash: string
): Promise<MessagingApprovalProof | null> {
  if (!userId || !actionId) return null;
  const db = getDb();
  if (!db) return null;
  const ref = db.collection('pending_actions').doc(actionId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data() as Record<string, unknown> | undefined;
  if (
    !data ||
    data.userId !== userId ||
    data.status !== 'approved' ||
    data.payloadHash !== expectedHash ||
    typeof data.expiresAtIso !== 'string' ||
    Date.parse(data.expiresAtIso) <= Date.now()
  ) {
    return null;
  }
  await ref.update({ status: 'consumed', consumedAt: new Date().toISOString() });
  return {
    actionId,
    payloadHash: expectedHash,
    approved: true,
    approvedByUserId: userId,
    expiresAtIso: data.expiresAtIso,
  };
}

export async function verifyServerWorkplaceApproval(
  userId: string,
  approvalId: string,
  scope: { readonly provider: 'slack' | 'github' | 'linear'; readonly target: string }
): Promise<boolean> {
  if (!userId || !approvalId) return false;
  const db = getDb();
  if (!db) return false;
  const ref = db.collection('pending_actions').doc(approvalId);
  const snap = await ref.get();
  if (!snap.exists) return false;
  const data = snap.data() as Record<string, unknown> | undefined;
  if (
    !data ||
    data.userId !== userId ||
    data.status !== 'approved' ||
    data.provider !== scope.provider ||
    data.target !== scope.target ||
    typeof data.expiresAtIso !== 'string' ||
    Date.parse(data.expiresAtIso) <= Date.now()
  ) {
    return false;
  }
  await ref.update({ status: 'consumed', consumedAt: new Date().toISOString() });
  return true;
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
