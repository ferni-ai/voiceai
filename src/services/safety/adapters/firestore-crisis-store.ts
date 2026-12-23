/**
 * Firestore Crisis Store Adapter (L1 platform).
 *
 * Pure move of Firestore persistence out of `src/services/safety/index.ts`
 * so L3:judgment has zero vendor SDK or Firestore imports (#5959).
 *
 * @module services/safety/adapters/firestore-crisis-store
 */

import { type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../../../utils/firebase-admin-app.js';
import { removeUndefined } from '../../../utils/firestore-utils.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { StoredCrisisEvent } from '../ports/crisis-event-store.js';

const log = createLogger({ module: 'Safety' });

let firestoreInstance: Firestore | null = null;
let firestoreInitAttempted = false;

function getFirestoreInstance(): Firestore | null {
  if (firestoreInstance) return firestoreInstance;
  if (firestoreInitAttempted) return null;

  firestoreInitAttempted = true;
  try {
    firestoreInstance = getAdminFirestore();
    return firestoreInstance;
  } catch (error) {
    log.warn({ error }, 'Firestore not available - crisis events will only be logged');
    return null;
  }
}

const CRISIS_EVENTS_COLLECTION = 'crisis_events';

/**
 * Record one crisis event. Each field is set here by name, so nothing else a caller
 * passes is stored. No alert is sent (Seth, 2026-10-25). Never throws: a failure is
 * logged with ids and an error code only.
 */
export async function recordCrisisEvent(
  event: Omit<StoredCrisisEvent, 'createdAt'>,
  firestore?: Firestore
): Promise<void> {
  const { userId, sessionId, personaId, crisisType, severity, reader, resourcesProvided } = event;
  const stored: StoredCrisisEvent = {
    userId,
    sessionId,
    personaId,
    crisisType,
    severity,
    reader,
    resourcesProvided,
    createdAt: new Date(),
  };
  const db = firestore ?? getFirestoreInstance();
  try {
    if (!db) throw Object.assign(new Error('no Firestore'), { code: 'no-firestore' });
    await db.collection(CRISIS_EVENTS_COLLECTION).add(removeUndefined(stored));
    log.info({ userId, sessionId, severity, reader }, 'Crisis event recorded');
  } catch (error) {
    // The code only, and only when it looks like one: a message can quote the caller
    const code = String((error as { code?: unknown } | null)?.code ?? '');
    const safe = /^[\w.-]{1,40}$/.test(code) ? code : 'unknown';
    log.error({ userId, sessionId, code: safe }, 'Crisis event not stored');
  }
}
