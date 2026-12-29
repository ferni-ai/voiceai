/**
 * The email we may use to reach a member ourselves: only the one Firebase
 * verified on their account, never one the model heard. A `phone:` account has
 * none.
 *
 * @module services/outreach/verified-email
 */
import type { UserRecord } from 'firebase-admin/auth';
import { getFirebaseUser, getFirebaseUserOrThrow } from '../identity/firebase-auth.js';

const verified = (user: UserRecord | null): string | undefined =>
  user?.emailVerified ? (user.email ?? undefined) : undefined;

export async function verifiedEmailOf(userId: string): Promise<string | undefined> {
  return userId.startsWith('phone:') ? undefined : verified(await getFirebaseUser(userId));
}

/** The same, for a caller that must not take a failed lookup for "no verified email". */
export async function verifiedEmailOrThrow(userId: string): Promise<string | undefined> {
  return userId.startsWith('phone:') ? undefined : verified(await getFirebaseUserOrThrow(userId));
}
