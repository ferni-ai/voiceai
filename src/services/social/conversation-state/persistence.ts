/**
 * Debounced Firestore persistence adapter for Conversation State.
 *
 * Uses dependency-injected Firestore handle & server timestamp providers so
 * domain state management remains decoupled from L1 SDK details.
 *
 * @module services/social/conversation-state/persistence
 */

import { getLogger } from '../../../utils/safe-logger.js';

const USERS_COLLECTION = 'bogle_users';
const CONVERSATION_STATE_DOC = 'conversation_state';
const PERSIST_DEBOUNCE_MS = 2000;

export interface PersistableConversationState {
  readonly userId: string;
  readonly sessionId: string;
  toJSON: () => Record<string, unknown>;
}

export interface ConversationPersistenceDeps {
  getDb: () => FirebaseFirestore.Firestore | null;
  getServerTimestamp: () => Promise<unknown>;
}

const pendingPersists = new Map<string, NodeJS.Timeout>();

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function serializeForFirestore(
  data: Record<string, unknown>,
  timestampField: 'persistedAt' | 'archivedAt',
  serverTimestamp: unknown
): Record<string, unknown> {
  const emotional = (data.emotional ?? {}) as Record<string, unknown>;
  return stripUndefined({
    ...data,
    startedAt: data.startedAt instanceof Date ? data.startedAt.toISOString() : data.startedAt,
    lastActivityAt:
      data.lastActivityAt instanceof Date ? data.lastActivityAt.toISOString() : data.lastActivityAt,
    emotional: {
      ...emotional,
      updatedAt:
        emotional.updatedAt instanceof Date
          ? emotional.updatedAt.toISOString()
          : emotional.updatedAt,
    },
    [timestampField]: serverTimestamp,
  });
}

export function cancelPendingPersist(userId: string): boolean {
  const pending = pendingPersists.get(userId);
  if (!pending) return false;
  clearTimeout(pending);
  pendingPersists.delete(userId);
  return true;
}

export function scheduleDebouncedPersist(
  manager: PersistableConversationState,
  deps: ConversationPersistenceDeps
): void {
  const existing = pendingPersists.get(manager.userId);
  if (existing) {
    clearTimeout(existing);
  }

  const timeout = setTimeout(() => {
    pendingPersists.delete(manager.userId);
    void persistConversationStateToFirestore(manager, deps);
  }, PERSIST_DEBOUNCE_MS);

  pendingPersists.set(manager.userId, timeout);
}

async function persistConversationStateToFirestore(
  manager: PersistableConversationState,
  deps: ConversationPersistenceDeps
): Promise<boolean> {
  const log = getLogger();
  try {
    const db = deps.getDb();
    if (!db) {
      log.warn(
        { userId: manager.userId, sessionId: manager.sessionId },
        '💾 PERSIST FAIL: Firestore not available'
      );
      return false;
    }

    const path = `${USERS_COLLECTION}/${manager.userId}/${CONVERSATION_STATE_DOC}/latest`;
    const serverTs = await deps.getServerTimestamp();
    const firestoreData = serializeForFirestore(manager.toJSON(), 'persistedAt', serverTs);

    await db.doc(path).set(firestoreData);
    log.info(
      { userId: manager.userId, sessionId: manager.sessionId, path },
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

export async function loadConversationStateRecord(
  userId: string,
  getDb: () => FirebaseFirestore.Firestore | null
): Promise<Record<string, unknown> | null> {
  try {
    const db = getDb();
    if (!db) return null;

    const path = `${USERS_COLLECTION}/${userId}/${CONVERSATION_STATE_DOC}/latest`;
    const doc = await db.doc(path).get();
    if (!doc.exists) return null;

    const data = doc.data();
    getLogger().debug({ userId }, '📖 Conversation state loaded from Firestore');
    return (data ?? null) as Record<string, unknown> | null;
  } catch (error) {
    getLogger().warn({ userId, error: String(error) }, 'Failed to load conversation state');
    return null;
  }
}

export async function archiveConversationState(
  manager: PersistableConversationState,
  deps: ConversationPersistenceDeps
): Promise<boolean> {
  const log = getLogger();
  try {
    const db = deps.getDb();
    if (!db) {
      log.warn(
        { userId: manager.userId, sessionId: manager.sessionId },
        '📦 ARCHIVE FAIL: Firestore not available'
      );
      return false;
    }

    const archivePath = `${USERS_COLLECTION}/${manager.userId}/${CONVERSATION_STATE_DOC}/archive/${manager.sessionId}`;
    const serverTs = await deps.getServerTimestamp();
    const firestoreData = serializeForFirestore(manager.toJSON(), 'archivedAt', serverTs);

    await db.doc(archivePath).set(firestoreData);
    log.info(
      { userId: manager.userId, sessionId: manager.sessionId, archivePath },
      '📦 Conversation state archived'
    );
    return true;
  } catch (error) {
    log.warn(
      { error: String(error), userId: manager.userId },
      'Failed to archive conversation state'
    );
    return false;
  }
}
