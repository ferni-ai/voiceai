/**
 * Durable Firestore OAuth state store (`oauth_states/{state}`) for Sonos CSRF protection.
 *
 * Enforces a 10-minute TTL (`expiresAt`) and atomic consume-once deletion via
 * Firestore transactions so multi-instance OAuth callbacks never fail CSRF or
 * allow replay. Falls back to RAM only when Firestore is unavailable in unit tests.
 *
 * @module services/stores/sonos-oauth-state-store
 */
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { createManagedInterval, type ManagedInterval } from '../../utils/managed-interval.js';

const OAUTH_STATES_COLLECTION = 'oauth_states';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

interface OAuthStateDoc {
  provider: 'sonos';
  userId: string;
  createdAt: number;
  expiresAt: string;
  expiresAtMs: number;
}

const fallbackStates = new Map<string, { userId: string; expiresAtMs: number }>();

const cleanupInterval: ManagedInterval = createManagedInterval(
  () => {
    const now = Date.now();
    for (const [state, data] of fallbackStates) {
      if (now > data.expiresAtMs) fallbackStates.delete(state);
    }
  },
  60_000,
  { unref: true, label: 'smart-home-oauth-cleanup' }
);

export function disposeSonosOAuthCleanup(): void {
  cleanupInterval.dispose();
}

function getOAuthFirestore(): ReturnType<typeof getAdminFirestore> | null {
  try {
    return getAdminFirestore();
  } catch {
    return null;
  }
}

export async function saveSonosOAuthState(state: string, userId: string): Promise<void> {
  const now = Date.now();
  const expiresAtMs = now + OAUTH_STATE_TTL_MS;
  const doc: OAuthStateDoc = {
    provider: 'sonos',
    userId,
    createdAt: now,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
  };
  const db = getOAuthFirestore();
  if (!db) {
    fallbackStates.set(state, { userId, expiresAtMs });
    return;
  }
  await db.collection(OAUTH_STATES_COLLECTION).doc(state).set(doc);
}

/** Atomically consume a Sonos OAuth state token once; returns userId if valid and unexpired. */
export async function consumeSonosOAuthState(state: string): Promise<string | null> {
  const now = Date.now();
  const db = getOAuthFirestore();
  if (!db) {
    const local = fallbackStates.get(state);
    if (!local) return null;
    fallbackStates.delete(state);
    return local.expiresAtMs >= now ? local.userId : null;
  }

  const ref = db.collection(OAUTH_STATES_COLLECTION).doc(state);
  const consumed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() as Partial<OAuthStateDoc> | undefined;
    if (typeof (tx as { delete?: (r: typeof ref) => unknown }).delete === 'function') {
      tx.delete(ref);
    } else {
      await ref.delete();
    }
    return data ?? null;
  });

  if (!consumed || consumed.provider !== 'sonos' || typeof consumed.userId !== 'string') {
    return null;
  }
  const expiresAtMs =
    typeof consumed.expiresAtMs === 'number'
      ? consumed.expiresAtMs
      : consumed.expiresAt
        ? Date.parse(consumed.expiresAt)
        : 0;
  return Number.isFinite(expiresAtMs) && expiresAtMs >= now ? consumed.userId : null;
}
