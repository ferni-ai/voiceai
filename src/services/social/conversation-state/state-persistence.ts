/**
 * Firestore persistence for conversation state, moved unchanged from conversation-state.ts.
 *
 * @module services/social/conversation-state/state-persistence
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { removeUndefined } from '../../../utils/firestore-utils.js';
import { getDb, safeSet } from '../../../utils/safe-firestore.js';
import type { ConversationStateManager } from '../conversation-state.js';

// ============================================================================
// FIRESTORE PERSISTENCE
// ============================================================================

const USERS_COLLECTION = 'bogle_users';
const CONVERSATION_STATE_DOC = 'conversation_state';

/**
 * Get Firestore instance using shared utility
 * Uses centralized getDb() which handles initialization safely
 */
async function getFirestoreDb(): Promise<FirebaseFirestore.Firestore | null> {
  const db = getDb();
  if (!db) {
    getLogger().debug({}, 'getFirestoreDb: Firestore not available from shared utility');
  }
  return db;
}

/**
 * Debounce helper to avoid too many Firestore writes
 */
const pendingPersists = new Map<string, NodeJS.Timeout>();
const PERSIST_DEBOUNCE_MS = 2000; // Debounce writes by 2 seconds

function debouncedPersist(userId: string, state: ConversationStateManager): void {
  const existing = pendingPersists.get(userId);
  if (existing) {
    clearTimeout(existing);
  }

  const timeout = setTimeout(() => {
    pendingPersists.delete(userId);
    void persistConversationStateToFirestore(state);
  }, PERSIST_DEBOUNCE_MS);

  pendingPersists.set(userId, timeout);
}

/**
 * Persist conversation state to Firestore
 */
async function persistConversationStateToFirestore(
  manager: ConversationStateManager
): Promise<boolean> {
  const log = getLogger();
  try {
    const db = await getFirestoreDb();
    if (!db) {
      log.warn(
        { userId: manager.userId, sessionId: manager.sessionId },
        '💾 PERSIST FAIL: Firestore not available'
      );
      return false;
    }

    const { userId } = manager;
    const path = `${USERS_COLLECTION}/${userId}/${CONVERSATION_STATE_DOC}/latest`;
    const { FieldValue } = await import('@google-cloud/firestore');

    const data = manager.toJSON();

    // Convert dates to ISO strings for Firestore
    const firestoreData = removeUndefined({
      ...data,
      startedAt: data.startedAt instanceof Date ? data.startedAt.toISOString() : data.startedAt,
      lastActivityAt:
        data.lastActivityAt instanceof Date
          ? data.lastActivityAt.toISOString()
          : data.lastActivityAt,
      emotional: {
        ...(data.emotional as Record<string, unknown>),
        updatedAt:
          (data.emotional as Record<string, unknown>).updatedAt instanceof Date
            ? ((data.emotional as Record<string, unknown>).updatedAt as Date).toISOString()
            : (data.emotional as Record<string, unknown>).updatedAt,
      },
      persistedAt: FieldValue.serverTimestamp(),
    });

    await safeSet(db.doc(path), firestoreData);
    log.info(
      { userId, sessionId: manager.sessionId, path },
      '💾 Conversation state persisted to Firestore'
    );
    return true;
  } catch (error) {
    log.warn(
      { error: String(error), userId: manager.userId, sessionId: manager.sessionId },
      'Failed to persist conversation state'
    );
    return false;
  }
}

/**
 * Load conversation state from Firestore
 */
export async function loadConversationStateFromFirestore(
  userId: string
): Promise<Record<string, unknown> | null> {
  try {
    const db = await getFirestoreDb();
    if (!db) return null;

    const path = `${USERS_COLLECTION}/${userId}/${CONVERSATION_STATE_DOC}/latest`;
    const doc = await db.doc(path).get();

    if (!doc.exists) return null;

    const data = doc.data();
    const log = getLogger();
    log.debug({ userId }, '📖 Conversation state loaded from Firestore');
    return data as Record<string, unknown>;
  } catch (error) {
    const log = getLogger();
    log.warn({ userId, error: String(error) }, 'Failed to load conversation state');
    return null;
  }
}

/**
 * Archive conversation state when session ends
 */
async function archiveConversationState(manager: ConversationStateManager): Promise<boolean> {
  const log = getLogger();
  try {
    const db = await getFirestoreDb();
    if (!db) {
      log.warn(
        { userId: manager.userId, sessionId: manager.sessionId },
        '📦 ARCHIVE FAIL: Firestore not available'
      );
      return false;
    }

    const { userId } = manager;
    const { sessionId } = manager;
    const archivePath = `${USERS_COLLECTION}/${userId}/${CONVERSATION_STATE_DOC}/archive/${sessionId}`;
    const { FieldValue } = await import('@google-cloud/firestore');

    const data = manager.toJSON();

    // Convert dates to ISO strings for Firestore
    const firestoreData = removeUndefined({
      ...data,
      startedAt: data.startedAt instanceof Date ? data.startedAt.toISOString() : data.startedAt,
      lastActivityAt:
        data.lastActivityAt instanceof Date
          ? data.lastActivityAt.toISOString()
          : data.lastActivityAt,
      emotional: {
        ...(data.emotional as Record<string, unknown>),
        updatedAt:
          (data.emotional as Record<string, unknown>).updatedAt instanceof Date
            ? ((data.emotional as Record<string, unknown>).updatedAt as Date).toISOString()
            : (data.emotional as Record<string, unknown>).updatedAt,
      },
      archivedAt: FieldValue.serverTimestamp(),
    });

    await safeSet(db.doc(archivePath), firestoreData);
    log.info({ userId, sessionId, archivePath }, '📦 Conversation state archived');
    return true;
  } catch (error) {
    log.warn(
      { error: String(error), userId: manager.userId },
      'Failed to archive conversation state'
    );
    return false;
  }
}

export { archiveConversationState, debouncedPersist, pendingPersists };
