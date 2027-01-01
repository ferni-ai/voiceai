/**
 * Conversation State Service
 *
 * Central service for managing conversation context that all tools can share.
 * Enables human-level conversation by providing:
 * - Shared context across tool calls
 * - Emotional state tracking
 * - Topic management
 * - Natural conversation flow signals
 *
 * USAGE:
 *   const state = getConversationState(userId);
 *   state.setEmotionalContext({ sentiment: 'positive', urgency: 2 });
 *   const emotion = state.getEmotionalContext();
 *
 * PERSISTENCE:
 *   // Enable Firestore persistence
 *   initializeConversationStatePersistence({ firestore: firestoreInstance });
 *
 *   // State is automatically persisted on changes
 *   // and can be recovered on server restart
 */

import { createSessionId, createUserId, type SessionId, type UserId } from '../../types/branded.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  archiveConversationState,
  debouncedPersist,
  loadConversationStateFromFirestore,
  pendingPersists,
} from './conversation-state/state-persistence.js';
import {
  createDefaultEmotionalContext,
  createDefaultFlowContext,
  createDefaultGameContext,
  createDefaultToolExecutionData,
  createDefaultTopicContext,
  createDefaultUserContext,
  type ConversationState,
  type EmotionalContext,
  type FlowContext,
  type GameContext,
  type ToolExecutionData,
  type ToolHistoryEntry,
  type TopicContext,
  type UserContext,
} from './conversation-state/state-types.js';

export { loadConversationStateFromFirestore } from './conversation-state/state-persistence.js';
export type {
  ConversationState,
  EmotionalContext,
  FlowContext,
  GameContext,
  ToolExecutionData,
  ToolHistoryEntry,
  TopicContext,
  UserContext,
} from './conversation-state/state-types.js';

// ============================================================================
// CONVERSATION STATE MANAGER
// ============================================================================

/**
 * Manages conversation state for a single session
 */
export class ConversationStateManager {
  private state: ConversationState;
  private logger = getLogger();
  private persistenceEnabled = false;

  constructor(sessionId: SessionId, userId: UserId, agentId: string) {
    const now = new Date();

    this.state = {
      sessionId,
      userId,
      agentId,
      emotional: createDefaultEmotionalContext(),
      topic: createDefaultTopicContext(),
      flow: createDefaultFlowContext(),
      user: createDefaultUserContext(userId),
      toolExecution: createDefaultToolExecutionData(),
      game: createDefaultGameContext(),
      startedAt: now,
      lastActivityAt: now,
    };
  }

  /**
   * Enable Firestore persistence for this session
   * Call this after creating the manager to auto-persist changes
   */
  enablePersistence(): void {
    this.persistenceEnabled = true;
    this.logger.info(
      { userId: this.userId, sessionId: this.sessionId },
      '💾 Conversation state persistence enabled'
    );
  }

  /**
   * Check if persistence is enabled
   */
  isPersistenceEnabled(): boolean {
    return this.persistenceEnabled;
  }

  // ============================================================================
  // GETTERS
  // ============================================================================

  get sessionId(): SessionId {
    return this.state.sessionId;
  }

  get userId(): string {
    return this.state.userId;
  }

  get agentId(): string {
    return this.state.agentId;
  }

  getState(): Readonly<ConversationState> {
    return this.state;
  }

  getEmotionalContext(): Readonly<EmotionalContext> {
    return this.state.emotional;
  }

  getTopicContext(): Readonly<TopicContext> {
    return this.state.topic;
  }

  getFlowContext(): Readonly<FlowContext> {
    return this.state.flow;
  }

  getUserContext(): Readonly<UserContext> {
    return this.state.user;
  }

  getToolExecutionData(): Readonly<ToolExecutionData> {
    return this.state.toolExecution;
  }

  getGameContext(): Readonly<GameContext> {
    return this.state.game;
  }

  // ============================================================================
  // GAME CONTEXT
  // ============================================================================

  /**
   * Update game context
   */
  setGameContext(updates: Partial<GameContext>): void {
    this.state.game = {
      ...this.state.game,
      ...updates,
    };
    this.touch();
    this.logger.debug({ updates }, '🎮 Game context updated');
  }

  /**
   * Start a game
   */
  startGame(gameType: string, initialData?: Record<string, unknown>): void {
    this.state.game = {
      isActive: true,
      gameType,
      currentRound: 1,
      score: 0,
      awaitingAnswer: false,
      gameData: initialData,
      startedAt: new Date(),
    };
    this.touch();
    this.logger.info({ gameType }, '🎮 Game started');
  }

  /**
   * End the current game
   */
  endGame(): void {
    this.state.game = {
      isActive: false,
    };
    this.touch();
    this.logger.info('🎮 Game ended');
  }

  /**
   * Check if a game is active
   */
  isGameActive(): boolean {
    return this.state.game.isActive;
  }

  // ============================================================================
  // EMOTIONAL CONTEXT
  // ============================================================================

  setEmotionalContext(updates: Partial<EmotionalContext>): void {
    this.state.emotional = {
      ...this.state.emotional,
      ...updates,
      updatedAt: new Date(),
    };
    this.touch();
    this.logger.debug({ updates }, '💭 Emotional context updated');
  }

  detectEmotion(emotion: EmotionalContext['emotions'][0]): void {
    if (!this.state.emotional.emotions.includes(emotion)) {
      this.state.emotional.emotions.push(emotion);
      this.state.emotional.updatedAt = new Date();
      this.touch();
    }
  }

  setUrgency(level: number): void {
    this.state.emotional.urgency = Math.max(1, Math.min(5, level));
    this.state.emotional.updatedAt = new Date();
    this.touch();
  }

  // ============================================================================
  // TOPIC CONTEXT
  // ============================================================================

  setCurrentTopic(topic: string): void {
    // End previous topic if exists
    if (this.state.topic.current && this.state.topic.history.length > 0) {
      const lastTopic = this.state.topic.history[this.state.topic.history.length - 1];
      if (!lastTopic.endedAt) {
        lastTopic.endedAt = new Date();
      }
    }

    this.state.topic.current = topic;
    this.state.topic.history.push({
      topic,
      startedAt: new Date(),
      depth: 'shallow',
    });
    this.touch();
    this.logger.debug({ topic }, '📍 Topic changed');
  }

  deepenTopic(): void {
    if (this.state.topic.history.length > 0) {
      const current = this.state.topic.history[this.state.topic.history.length - 1];
      if (current.depth === 'shallow') {
        current.depth = 'moderate';
      } else if (current.depth === 'moderate') {
        current.depth = 'deep';
      }
    }
  }

  addCircleBackTopic(topic: string, reason: string): void {
    this.state.topic.pendingCircleBack.push({
      topic,
      reason,
      mentionedAt: new Date(),
    });
    this.touch();
    this.logger.debug({ topic, reason }, '🔄 Circle-back topic added');
  }

  getNextCircleBack(): { topic: string; reason: string } | null {
    if (this.state.topic.pendingCircleBack.length === 0) {
      return null;
    }
    const next = this.state.topic.pendingCircleBack.shift()!;
    return { topic: next.topic, reason: next.reason };
  }

  // ============================================================================
  // FLOW CONTEXT
  // ============================================================================

  incrementTurn(): void {
    this.state.flow.turnCount++;
    this.updateDuration();
    this.checkWrapUpSignals();
    this.touch();
  }

  private updateDuration(): void {
    const now = new Date();
    this.state.flow.durationMinutes = Math.round(
      (now.getTime() - this.state.startedAt.getTime()) / (1000 * 60)
    );
  }

  private checkWrapUpSignals(): void {
    const reasons: string[] = [];

    // Long conversation
    if (this.state.flow.durationMinutes > 30) {
      reasons.push('Long conversation (30+ minutes)');
    }

    // Many turns
    if (this.state.flow.turnCount > 50) {
      reasons.push('Many turns (50+)');
    }

    // User wants to leave
    if (this.state.flow.userWantsToLeave) {
      reasons.push('User indicated they need to go');
    }

    // Topic fatigue
    if (this.state.emotional.topicFatigue) {
      reasons.push('Topic fatigue detected');
    }

    this.state.flow.suggestWrapUp = reasons.length > 0;
    this.state.flow.wrapUpReasons = reasons;
  }

  markSilence(): void {
    this.state.flow.silenceDetected = true;
    this.touch();
  }

  clearSilence(): void {
    this.state.flow.silenceDetected = false;
    this.touch();
  }

  markUserWantsToLeave(): void {
    this.state.flow.userWantsToLeave = true;
    this.checkWrapUpSignals();
    this.touch();
    this.logger.info('👋 User indicated they want to leave');
  }

  shouldWrapUp(): { should: boolean; reasons: string[] } {
    return {
      should: this.state.flow.suggestWrapUp,
      reasons: this.state.flow.wrapUpReasons,
    };
  }

  // ============================================================================
  // USER CONTEXT
  // ============================================================================

  setUserName(name: string): void {
    this.state.user.name = name;
    this.touch();
    this.logger.info({ name }, '👤 User name set');
  }

  addKeyMoment(moment: string): void {
    this.state.user.keyMoments.push(moment);
    this.touch();
  }

  setPreference(key: string, value: string): void {
    this.state.user.preferences.set(key, value);
    this.touch();
  }

  getPreference(key: string): string | undefined {
    return this.state.user.preferences.get(key);
  }

  addFactToRemember(
    fact: string,
    category: UserContext['factsToRemember'][0]['category'],
    importance: UserContext['factsToRemember'][0]['importance']
  ): void {
    this.state.user.factsToRemember.push({ fact, category, importance });
    this.touch();
    this.logger.debug({ fact, category, importance }, '📝 Fact to remember added');
  }

  // ============================================================================
  // TOOL EXECUTION
  // ============================================================================

  /**
   * Record a tool call with full history tracking.
   *
   * CRITICAL: This enables the LLM to answer "what did you just do?" by
   * maintaining a history of recent tool executions with timestamps.
   *
   * @param toolName - The tool ID that was called
   * @param resultSummary - Human-readable result summary
   * @param options - Additional options for history tracking
   */
  recordToolCall(
    toolName: string,
    resultSummary?: string,
    options?: {
      success?: boolean;
      userRequest?: string;
    }
  ): void {
    this.state.toolExecution.lastToolCalled = toolName;
    this.state.toolExecution.lastToolResult = resultSummary;

    // Add to recently used (keep last 5)
    this.state.toolExecution.recentlyUsedTools.unshift(toolName);
    if (this.state.toolExecution.recentlyUsedTools.length > 5) {
      this.state.toolExecution.recentlyUsedTools.pop();
    }

    // Add to history (keep last 10 entries)
    // This is the KEY fix for "LLM doesn't know what it just did"
    const historyEntry: ToolHistoryEntry = {
      toolId: toolName,
      result: resultSummary || 'Completed',
      success: options?.success ?? true,
      userRequest: options?.userRequest,
      timestamp: Date.now(),
    };
    this.state.toolExecution.history.unshift(historyEntry);
    if (this.state.toolExecution.history.length > 10) {
      this.state.toolExecution.history.pop();
    }

    this.touch();
    this.logger.debug(
      {
        toolName,
        success: options?.success ?? true,
        historyLength: this.state.toolExecution.history.length,
      },
      '🔧 Tool call recorded with history'
    );
  }

  /**
   * Get recent tool execution history for LLM context injection.
   * Returns the last N tool executions with their results.
   */
  getToolHistory(limit = 5): ToolHistoryEntry[] {
    return this.state.toolExecution.history.slice(0, limit);
  }

  /**
   * Mark a tool as starting execution (in-flight state).
   * P0-#4 fix: Enables LLM to know a tool is running.
   *
   * @param toolId - The tool that's starting
   * @param expectedDurationMs - Expected duration based on tool type
   */
  startToolExecution(toolId: string, expectedDurationMs?: number): void {
    this.state.toolExecution.toolInFlight = {
      toolId,
      startedAt: Date.now(),
      expectedDurationMs,
    };
    this.touch();
    this.logger.debug({ toolId, expectedDurationMs }, '🔧 Tool execution started (in-flight)');
  }

  /**
   * Mark a tool as finished execution (clears in-flight state).
   * Should be called after recordToolCall() or on tool error.
   */
  endToolExecution(): void {
    if (this.state.toolExecution.toolInFlight) {
      const duration = Date.now() - this.state.toolExecution.toolInFlight.startedAt;
      this.logger.debug(
        { toolId: this.state.toolExecution.toolInFlight.toolId, durationMs: duration },
        '🔧 Tool execution ended'
      );
      this.state.toolExecution.toolInFlight = undefined;
      this.touch();
    }
  }

  /**
   * Get the currently executing tool (if any).
   * Returns null if no tool is in-flight.
   */
  getToolInFlight(): {
    toolId: string;
    startedAt: number;
    elapsedMs: number;
    expectedDurationMs?: number;
  } | null {
    const inFlight = this.state.toolExecution.toolInFlight;
    if (!inFlight) return null;

    return {
      toolId: inFlight.toolId,
      startedAt: inFlight.startedAt,
      elapsedMs: Date.now() - inFlight.startedAt,
      expectedDurationMs: inFlight.expectedDurationMs,
    };
  }

  suggestNextTools(toolNames: string[]): void {
    this.state.toolExecution.suggestedNextTools = toolNames;
    this.touch();
  }

  shouldAvoidTool(toolName: string): boolean {
    return this.state.toolExecution.recentlyUsedTools.includes(toolName);
  }

  // ============================================================================
  // UTILITY
  // ============================================================================

  private touch(): void {
    this.state.lastActivityAt = new Date();

    // Trigger debounced persistence if enabled
    if (this.persistenceEnabled) {
      debouncedPersist(this.state.userId, this);
    }
  }

  /**
   * Get a summary suitable for passing to LLM context
   */
  getSummaryForLLM(): string {
    const parts: string[] = [];

    // User info
    if (this.state.user.name) {
      parts.push(`User: ${this.state.user.name}`);
    }

    // Emotional state
    if (this.state.emotional.emotions.length > 0) {
      parts.push(`Emotions: ${this.state.emotional.emotions.join(', ')}`);
    }
    if (this.state.emotional.urgency !== 3) {
      parts.push(`Urgency: ${this.state.emotional.urgency}/5`);
    }

    // Topic
    if (this.state.topic.current) {
      parts.push(`Current topic: ${this.state.topic.current}`);
    }

    // Key moments
    if (this.state.user.keyMoments.length > 0) {
      parts.push(`Key moments: ${this.state.user.keyMoments.slice(-3).join('; ')}`);
    }

    // Flow
    parts.push(`Turn: ${this.state.flow.turnCount}, Duration: ${this.state.flow.durationMinutes}m`);

    if (this.state.flow.suggestWrapUp) {
      parts.push(`⚠️ Consider wrapping up: ${this.state.flow.wrapUpReasons.join(', ')}`);
    }

    return parts.join('\n');
  }

  /**
   * Export state for persistence
   */
  toJSON(): Record<string, unknown> {
    return {
      ...this.state,
      user: {
        ...this.state.user,
        preferences: Object.fromEntries(this.state.user.preferences),
      },
    };
  }

  /**
   * Import state from persistence
   */
  static fromJSON(data: Record<string, unknown>): ConversationStateManager {
    const manager = new ConversationStateManager(
      createSessionId(data.sessionId as string),
      createUserId(data.userId as string),
      data.agentId as string
    );

    // Restore state
    const state = data as unknown as ConversationState;
    manager.state = {
      ...state,
      startedAt: new Date(state.startedAt),
      lastActivityAt: new Date(state.lastActivityAt),
      emotional: {
        ...state.emotional,
        updatedAt: new Date(state.emotional.updatedAt),
      },
      topic: {
        ...state.topic,
        history: state.topic.history.map((h) => ({
          ...h,
          startedAt: new Date(h.startedAt),
          endedAt: h.endedAt ? new Date(h.endedAt) : undefined,
        })),
        pendingCircleBack: state.topic.pendingCircleBack.map((p) => ({
          ...p,
          mentionedAt: new Date(p.mentionedAt),
        })),
      },
      user: {
        ...state.user,
        preferences: new Map(
          Object.entries((data.user as Record<string, unknown>).preferences || {})
        ),
      },
    };

    return manager;
  }
}

// ============================================================================
// GLOBAL STATE STORE
// ============================================================================

const activeConversations = new Map<string, ConversationStateManager>();

/**
 * Get or create conversation state for a session
 *
 * @param sessionId - Session identifier (string or branded SessionId)
 * @param userId - User identifier (string or branded UserId)
 * @param agentId - Agent/persona identifier
 */
export function getConversationState(
  sessionId: string | SessionId,
  userId: string | UserId = 'default',
  agentId = 'default'
): ConversationStateManager {
  // Convert to branded types if necessary
  const brandedSessionId = typeof sessionId === 'string' ? createSessionId(sessionId) : sessionId;
  const brandedUserId = typeof userId === 'string' ? createUserId(userId) : userId;

  let state = activeConversations.get(brandedSessionId as string);

  if (!state) {
    state = new ConversationStateManager(brandedSessionId, brandedUserId, agentId);
    activeConversations.set(brandedSessionId as string, state);
  }

  return state;
}

/**
 * Check if a conversation state exists
 */
export function hasConversationState(sessionId: string | SessionId): boolean {
  const id = typeof sessionId === 'string' ? sessionId : (sessionId as string);
  return activeConversations.has(id);
}

/**
 * End a conversation and clean up state
 * Archives state to Firestore if persistence was enabled
 */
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

    // Archive to Firestore if persistence was enabled
    if (persistenceEnabled) {
      // Cancel any pending debounced persist
      const pending = pendingPersists.get(manager.userId);
      if (pending) {
        clearTimeout(pending);
        pendingPersists.delete(manager.userId);
        log.debug({ userId: manager.userId }, 'Cancelled pending debounced persist');
      }

      // Archive the final state
      const archived = await archiveConversationState(manager);
      log.info({ sessionId: id, userId: manager.userId, archived }, '📦 Archive result');
    } else {
      // Nothing calls initConversationStateWithPersistence, so this is every call; other
      // pipelines save the call's memory. Debug, not a warning at the end of every call.
      log.debug({ sessionId: id }, '📦 Conversation state not archived (persistence off)');
    }

    activeConversations.delete(id);
    return finalState as ConversationState;
  }

  log.warn({ sessionId: id }, '📦 endConversation: No manager found for session');
  return null;
}

/**
 * Initialize conversation state with Firestore persistence
 *
 * This creates or gets a conversation state manager and enables persistence.
 * Optionally restores the last emotional context from Firestore for continuity.
 *
 * @param sessionId - Session identifier
 * @param userId - User identifier
 * @param agentId - Agent/persona identifier
 * @param restoreEmotionalContext - If true, attempts to restore last emotional state
 */
export async function initConversationStateWithPersistence(
  sessionId: string | SessionId,
  userId: string | UserId,
  agentId: string,
  restoreEmotionalContext = true
): Promise<ConversationStateManager> {
  const manager = getConversationState(sessionId, userId, agentId);
  manager.enablePersistence();

  // Optionally restore emotional context from last session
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

      const log = getLogger();
      log.info(
        { userId: userIdStr, sentiment: emotional.sentiment },
        '📖 Restored emotional context from last session'
      );
    }
  }

  return manager;
}

/**
 * Get all active session IDs
 */
export function getActiveSessionIds(): string[] {
  return Array.from(activeConversations.keys());
}

/**
 * Clean up stale conversations (older than maxAgeMinutes)
 */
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

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  getConversationState,
  hasConversationState,
  endConversation,
  getActiveSessionIds,
  cleanupStaleConversations,
  ConversationStateManager,
  // Persistence functions
  initConversationStateWithPersistence,
  loadConversationStateFromFirestore,
};
