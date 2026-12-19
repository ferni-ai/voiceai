/**
 * Conversation State Service
 *
 * Central service for managing conversation context that all tools can share:
 * Firestore sync/archival, active session registry, and re-exports of the
 * ConversationStateManager class and context types.
 */

import { createSessionId, createUserId, type SessionId, type UserId } from '../../types/branded.js';
import { removeUndefined } from '../../utils/firestore-utils.js';
import { getDb } from '../../utils/safe-firestore.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  ConversationStateManager,
  registerStatePersistCallback,
} from './conversation-state/state-manager.js';
import { buildFirestoreStateRecord } from './conversation-state/state-serialization.js';

export { ConversationStateManager } from './conversation-state/state-manager.js';

export interface EmotionalContext {
  sentiment: 'positive' | 'neutral' | 'negative' | 'mixed';
  emotions: Array<
    'happy' | 'excited' | 'calm' | 'anxious' | 'frustrated' | 'sad' | 'confused' | 'grateful'
  >;
  urgency: number;
  topicFatigue: boolean;
  confidence: number;
  updatedAt: Date;
}

export interface TopicContext {
  current: string | null;
  history: Array<{
    topic: string;
    startedAt: Date;
    endedAt?: Date;
    depth: 'shallow' | 'moderate' | 'deep';
  }>;
  pendingCircleBack: Array<{
    topic: string;
    reason: string;
    mentionedAt: Date;
  }>;
}

export interface FlowContext {
  suggestWrapUp: boolean;
  wrapUpReasons: string[];
  durationMinutes: number;
  turnCount: number;
  silenceDetected: boolean;
  userWantsToLeave: boolean;
}

export interface UserContext {
  name?: string;
  userId: UserId;
  keyMoments: string[];
  preferences: Map<string, string>;
  factsToRemember: Array<{
    fact: string;
    category: 'personal' | 'financial' | 'emotional' | 'goal' | 'preference';
    importance: 'low' | 'medium' | 'high';
  }>;
}

export interface ToolHistoryEntry {
  toolId: string;
  result: string;
  success: boolean;
  userRequest?: string;
  timestamp: number;
}

export interface ToolExecutionData {
  lastToolCalled?: string;
  lastToolResult?: string;
  suggestedNextTools: string[];
  recentlyUsedTools: string[];
  history: ToolHistoryEntry[];
  toolInFlight?: {
    toolId: string;
    startedAt: number;
    expectedDurationMs?: number;
  };
}

export interface GameContext {
  isActive: boolean;
  gameType?: string;
  currentRound?: number;
  score?: number;
  awaitingAnswer?: boolean;
  gameData?: Record<string, unknown>;
  startedAt?: Date;
}

export interface ConversationState {
  sessionId: SessionId;
  userId: UserId;
  agentId: string;
  emotional: EmotionalContext;
  topic: TopicContext;
  flow: FlowContext;
  user: UserContext;
  toolExecution: ToolExecutionData;
  game: GameContext;
  startedAt: Date;
  lastActivityAt: Date;
}

// ============================================================================
// FIRESTORE PERSISTENCE
// ============================================================================

const USERS_COLLECTION = 'bogle_users';
const CONVERSATION_STATE_DOC = 'conversation_state';
const pendingPersists = new Map<string, NodeJS.Timeout>();
const PERSIST_DEBOUNCE_MS = 2000;

async function getFirestoreDb(): Promise<FirebaseFirestore.Firestore | null> {
  const db = getDb();
  if (!db) {
    getLogger().debug({}, 'getFirestoreDb: Firestore not available from shared utility');
  }
  return db;
}

function debouncedPersist(userId: string, state: ConversationStateManager): void {
  const existing = pendingPersists.get(userId);
  if (existing) clearTimeout(existing);

  const timeout = setTimeout(() => {
    pendingPersists.delete(userId);
    void persistConversationStateToFirestore(state);
  }, PERSIST_DEBOUNCE_MS);

  pendingPersists.set(userId, timeout);
}

registerStatePersistCallback(debouncedPersist);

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
    const firestoreData = removeUndefined(
      buildFirestoreStateRecord(manager.toJSON(), 'persistedAt', FieldValue.serverTimestamp())
    );

    await db.doc(path).set(firestoreData);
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
    getLogger().debug({ userId }, '📖 Conversation state loaded from Firestore');
    return data as Record<string, unknown>;
  } catch (error) {
    getLogger().warn({ userId, error: String(error) }, 'Failed to load conversation state');
    return null;
  }
}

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

    const { userId, sessionId } = manager;
    const archivePath = `${USERS_COLLECTION}/${userId}/${CONVERSATION_STATE_DOC}/archive/${sessionId}`;
    const { FieldValue } = await import('@google-cloud/firestore');
    const firestoreData = removeUndefined(
      buildFirestoreStateRecord(manager.toJSON(), 'archivedAt', FieldValue.serverTimestamp())
    );

    await db.doc(archivePath).set(firestoreData);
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

// ============================================================================
// GLOBAL STATE STORE
// ============================================================================

const activeConversations = new Map<string, ConversationStateManager>();

export function getConversationState(
  sessionId: string | SessionId,
  userId: string | UserId = 'default',
  agentId = 'default'
): ConversationStateManager {
  const brandedSessionId = typeof sessionId === 'string' ? createSessionId(sessionId) : sessionId;
  const brandedUserId = typeof userId === 'string' ? createUserId(userId) : userId;

  let state = activeConversations.get(brandedSessionId as string);
  if (!state) {
    state = new ConversationStateManager(brandedSessionId, brandedUserId, agentId);
    activeConversations.set(brandedSessionId as string, state);
  }
  return state;
}

export function hasConversationState(sessionId: string | SessionId): boolean {
  const id = typeof sessionId === 'string' ? sessionId : (sessionId as string);
  return activeConversations.has(id);
}

export async function endConversation(
  sessionId: string | SessionId
): Promise<ConversationState | null> {
  const log = getLogger();
  const id = typeof sessionId === 'string' ? sessionId : (sessionId as string);
  const manager = activeConversations.get(id);

  log.debug({ sessionId: id, hasManager: !!manager }, 'endConversation called');

  if (manager) {
    const finalState = manager.getState();
    const persistenceEnabled = manager.isPersistenceEnabled();

    log.info(
      {
        sessionId: id,
        userId: manager.userId,
        persistenceEnabled,
        turnCount: finalState.flow.turnCount,
      },
      `📦 Ending conversation (persistence: ${persistenceEnabled ? 'enabled' : 'disabled'})`
    );

    if (persistenceEnabled) {
      const pending = pendingPersists.get(manager.userId);
      if (pending) {
        clearTimeout(pending);
        pendingPersists.delete(manager.userId);
        log.debug({ userId: manager.userId }, 'Cancelled pending debounced persist');
      }

      const archived = await archiveConversationState(manager);
      log.info({ sessionId: id, userId: manager.userId, archived }, '📦 Archive result');
    } else {
      log.debug({ sessionId: id }, '📦 Conversation state not archived (persistence off)');
    }

    activeConversations.delete(id);
    return finalState as ConversationState;
  }

  log.warn({ sessionId: id }, '📦 endConversation: No manager found for session');
  return null;
}

export async function initConversationStateWithPersistence(
  sessionId: string | SessionId,
  userId: string | UserId,
  agentId: string,
  restoreEmotionalContext = true
): Promise<ConversationStateManager> {
  const manager = getConversationState(sessionId, userId, agentId);
  manager.enablePersistence();

  if (restoreEmotionalContext) {
    const userIdStr = typeof userId === 'string' ? userId : (userId as string);
    const lastState = await loadConversationStateFromFirestore(userIdStr);

    if (lastState?.emotional) {
      const emotional = lastState.emotional as Record<string, unknown>;
      manager.setEmotionalContext({
        sentiment: emotional.sentiment as EmotionalContext['sentiment'],
        emotions: (emotional.emotions as EmotionalContext['emotions']) || [],
        urgency: (emotional.urgency as number) || 3,
        topicFatigue: (emotional.topicFatigue as boolean) || false,
        confidence: (emotional.confidence as number) || 0.5,
        updatedAt: new Date(),
      });

      getLogger().info(
        { userId: userIdStr, sentiment: emotional.sentiment },
        '📖 Restored emotional context from last session'
      );
    }
  }

  return manager;
}

export function getActiveSessionIds(): string[] {
  return Array.from(activeConversations.keys());
}

export function cleanupStaleConversations(maxAgeMinutes = 60): number {
  const now = new Date();
  let cleaned = 0;

  for (const [sessionId, manager] of activeConversations.entries()) {
    const state = manager.getState();
    const ageMinutes = (now.getTime() - state.lastActivityAt.getTime()) / (1000 * 60);

    if (ageMinutes > maxAgeMinutes) {
      activeConversations.delete(sessionId);
      cleaned++;
    }
  }

  return cleaned;
}

export default {
  getConversationState,
  hasConversationState,
  endConversation,
  getActiveSessionIds,
  cleanupStaleConversations,
  ConversationStateManager,
  initConversationStateWithPersistence,
  loadConversationStateFromFirestore,
};
