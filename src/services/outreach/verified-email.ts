/**
 * The email we may use to reach a member ourselves: only the one Firebase
 * verified on their account, never one the model heard. A `phone:` account has
 * none.
 *
 * @module services/outreach/verified-email
 */
import { getFirebaseUser } from '../identity/firebase-auth.js';

export async function verifiedEmailOf(userId: string): Promise<string | undefined> {
  if (userId.startsWith('phone:')) return undefined;
  const user = await getFirebaseUser(userId);
  return user?.emailVerified ? (user.email ?? undefined) : undefined;
}
