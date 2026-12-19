/**
 * Corrections, routing events, and A/B test persistence operations.
 */

import { createLogger } from '../../../utils/safe-logger.js';
import {
  COLLECTIONS,
  type CleanForFirestoreFn,
  type FirestoreDB,
  type PersistedABTest,
  type PersistedCorrection,
  type PersistedRoutingEvent,
  type Query,
} from './persistence-types.js';
import {
  CORRECTION_FIELDS,
  ROUTING_EVENT_RETENTION_MS,
  storedCorrection,
} from './stored-without-words.js';

const log = createLogger({ module: 'semantic-router:persistence' });

/** The stored fields, by name: a field a caller adds (the input, say) is never written */
const ROUTING_EVENT_FIELDS = [
  'id',
  'userId',
  'sessionId',
  'personaId',
  'inputLength',
  'intentCategory',
  'actionType',
  'toolId',
  'confidence',
  'matchedBy',
  'latencyMs',
  'outcome',
] as const satisfies ReadonlyArray<keyof PersistedRoutingEvent>;

export async function saveCorrectionWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  correction: PersistedCorrection
): Promise<void> {
  if (!db) {
    log.debug('Firestore not available - correction not persisted');
    return;
  }

  try {
    await db
      .collection(COLLECTIONS.CORRECTIONS)
      .doc(correction.id)
      .set(storedCorrection(correction, cleanForFirestore));

    log.debug({ correctionId: correction.id }, 'Correction persisted to Firestore');
  } catch (error) {
    log.error(
      { error: String(error), correctionId: correction.id },
      'Failed to persist correction'
    );
  }
}

export async function loadCorrectionsWith(
  db: FirestoreDB | null,
  options?: { userId?: string; since?: Date; limit?: number }
): Promise<PersistedCorrection[]> {
  if (!db) return [];

  try {
    let query = db.collection(COLLECTIONS.CORRECTIONS) as Query;

    if (options?.userId) {
      query = query.where('userId', '==', options.userId);
    }
    if (options?.since) {
      query = query.where('timestamp', '>=', options.since);
    }

    query = query.orderBy('timestamp', 'desc');

    if (options?.limit) {
      query = query.limit(options.limit);
    }

    const snapshot = await query.get();

    return snapshot.docs.map((doc) => {
      const data = doc.data()!;
      return {
        ...Object.fromEntries(CORRECTION_FIELDS.map((f) => [f, data[f]])),
        id: doc.id,
        timestamp:
          (data.timestamp as { toDate?: () => Date })?.toDate?.() ||
          new Date(data.timestamp as string),
      } as PersistedCorrection;
    });
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to load corrections');
    return [];
  }
}

export async function saveRoutingEventWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  event: PersistedRoutingEvent
): Promise<void> {
  if (!db) return;

  try {
    const dateStr = event.timestamp.toISOString().split('T')[0];
    const stored = Object.fromEntries(ROUTING_EVENT_FIELDS.map((f) => [f, event[f]]));
    const { outcome } = event;
    if (outcome) {
      const { toolExecuted, executionSuccess, corrected, llmFallbackUsed } = outcome;
      stored.outcome = { toolExecuted, executionSuccess, corrected, llmFallbackUsed };
    }
    await db
      .collection(COLLECTIONS.ROUTING_EVENTS)
      .doc(dateStr)
      .collection('events')
      .doc(event.id)
      .set({
        ...cleanForFirestore({ ...stored, timestamp: event.timestamp }),
        expireAt: new Date(event.timestamp.getTime() + ROUTING_EVENT_RETENTION_MS),
      });
  } catch (error) {
    log.debug({ error: String(error) }, 'Failed to persist routing event');
  }
}

export async function saveABTestWith(
  db: FirestoreDB | null,
  cleanForFirestore: CleanForFirestoreFn,
  test: PersistedABTest
): Promise<void> {
  if (!db) return;

  try {
    await db
      .collection(COLLECTIONS.AB_TESTS)
      .doc(test.testId)
      .set(
        cleanForFirestore({
          ...test,
          startDate: test.startDate,
          endDate: test.endDate || null,
          _updatedAt: new Date(),
        })
      );
  } catch (error) {
    log.error({ error: String(error), testId: test.testId }, 'Failed to persist A/B test');
  }
}

export async function loadABTestsWith(
  db: FirestoreDB | null,
  options?: { status?: 'running' | 'completed' | 'stopped' }
): Promise<PersistedABTest[]> {
  if (!db) return [];

  try {
    let query = db.collection(COLLECTIONS.AB_TESTS) as unknown as Query;

    if (options?.status) {
      query = query.where('status', '==', options.status);
    }

    const snapshot = await query.get();

    return snapshot.docs.map((doc) => {
      const data = doc.data()!;
      return {
        ...data,
        testId: doc.id,
        startDate: (data.startDate as { toDate?: () => Date })?.toDate?.() || new Date(),
        endDate: data.endDate ? (data.endDate as { toDate?: () => Date })?.toDate?.() : undefined,
      } as PersistedABTest;
    });
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to load A/B tests');
    return [];
  }
}
