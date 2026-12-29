/**
 * Who a private reply address belongs to: email_reply_tokens/{sha256(token)}.
 *
 * The random token is only in the address we send, so reading this store gives
 * nobody an address to write to. Each record names the member (userId), so
 * account deletion erases it (platform/user-stores.ts), and lasts 30 days.
 *
 * @module services/outreach/email-reply/reply-token-store
 */
import { createHash } from 'node:crypto';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';

const EMAIL_REPLY_TOKENS = 'email_reply_tokens';
const KEEP_MS = 30 * 24 * 3600_000;

/** The email a reply address was made for. */
export interface ReplyTokenOwner {
  userId: string;
  personaId: string;
  outreachId: string;
}

const docIdOf = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Throws when it can't be saved: an address nobody can look up must not go out. */
export async function saveReplyToken(
  token: string,
  owner: ReplyTokenOwner,
  now: Date
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore not available');
  await db
    .collection(EMAIL_REPLY_TOKENS)
    .doc(docIdOf(token))
    .create({
      userId: owner.userId,
      personaId: owner.personaId,
      outreachId: owner.outreachId,
      createdAt: now.toISOString(),
      expireAt: new Date(now.getTime() + KEEP_MS),
    });
}
