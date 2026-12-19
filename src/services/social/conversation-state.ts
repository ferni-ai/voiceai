/**
 * Conversation State Service.
 *
 * Thin public coordinator delegating types, per-session manager logic,
 * serialization, and Firestore persistence to focused submodules under
 * `./conversation-state/`.
 *
 * @module services/social/conversation-state
 */

import { createSessionId, createUserId, type SessionId, type UserId } from '../../types/branded.js';
import { getLogger } from '../../utils/safe-logger.js';
import { getDb } from '../../utils/safe-firestore.js';
import {
  ConversationStateManager,
  registerConversationPersistHook,
} from './conversation-state/manager.js';
import {
  archiveConversationState,
  cancelPendingPersist,
  loadConversationStateRecord,
  scheduleDebouncedPersist,
  type ConversationPersistenceDeps,
} from './conversation-state/persistence.js';
import type { ConversationState, EmotionalContext } from './conversation-state/types.js';

export type * from './conversation-state/types.js';

export { ConversationStateManager } from './conversation-state/manager.js';

const persistenceDeps: ConversationPersistenceDeps = {
  getDb,
  getServerTimestamp: async (): Promise<unknown> => {
    const { FieldValue } = await import('@google-cloud/firestore');
    return FieldValue.serverTimestamp();
  },
};

registerConversationPersistHook((manager) => {
  scheduleDebouncedPersist(manager, persistenceDeps);
});

export async function loadConversationStateFromFirestore(
  userId: string
): Promise<Record<string, unknown> | null> {
  return loadConversationStateRecord(userId, getDb);
}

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

  log.debug({ sessionId: id, hasManager: Boolean(manager) }, 'endConversation called');

  if (!manager) {
    log.warn({ sessionId: id }, '📦 endConversation: No manager found for session');
    return null;
  }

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
    if (cancelPendingPersist(manager.userId)) {
      log.debug({ userId: manager.userId }, 'Cancelled pending debounced persist');
    }
    const archived = await archiveConversationState(manager, persistenceDeps);
    log.info({ sessionId: id, userId: manager.userId, archived }, '📦 Archive result');
  } else {
    log.debug({ sessionId: id }, '📦 Conversation state not archived (persistence off)');
  }

  activeConversations.delete(id);
  return finalState as ConversationState;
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

    if (lastState?.emotional !== undefined) {
      const emotional = lastState.emotional as Record<string, unknown>;
      manager.setEmotionalContext({
        sentiment: emotional.sentiment as EmotionalContext['sentiment'],
        emotions: (emotional.emotions as EmotionalContext['emotions'] | undefined) ?? [],
        urgency: (emotional.urgency as number | undefined) ?? 3,
        topicFatigue: (emotional.topicFatigue as boolean | undefined) ?? false,
        confidence: (emotional.confidence as number | undefined) ?? 0.5,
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
