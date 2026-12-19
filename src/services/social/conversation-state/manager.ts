/**
 * Per-session ConversationStateManager.
 *
 * @module services/social/conversation-state/manager
 */

import {
  createSessionId,
  createUserId,
  type SessionId,
  type UserId,
} from '../../../types/branded.js';
import { getLogger } from '../../../utils/safe-logger.js';
import {
  buildSummaryForLLM,
  restoreStateFromJSON,
  serializeStateToJSON,
} from './manager-serialization.js';
import {
  applyDeepenTopic,
  applyDetectEmotion,
  applyEndToolExecution,
  applyStartGame,
  applyToolCallRecord,
  applyTopicChange,
  applyUrgency,
  createInitialConversationState,
  evaluateWrapUpSignals,
  readToolInFlight,
} from './state-mutators.js';
import type {
  ConversationState,
  EmotionalContext,
  FlowContext,
  GameContext,
  ToolExecutionData,
  ToolHistoryEntry,
  TopicContext,
  UserContext,
} from './types.js';

type PersistHook = (manager: ConversationStateManager) => void;
let registeredPersistHook: PersistHook | null = null;

export function registerConversationPersistHook(hook: PersistHook): void {
  registeredPersistHook = hook;
}

export class ConversationStateManager {
  private state: ConversationState;
  private logger = getLogger();
  private persistenceEnabled = false;

  constructor(sessionId: SessionId, userId: UserId, agentId: string) {
    this.state = createInitialConversationState(sessionId, userId, agentId);
  }

  enablePersistence(): void {
    this.persistenceEnabled = true;
    this.logger.info(
      { userId: this.userId, sessionId: this.sessionId },
      '💾 Conversation state persistence enabled'
    );
  }

  isPersistenceEnabled(): boolean {
    return this.persistenceEnabled;
  }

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

  setGameContext(updates: Partial<GameContext>): void {
    this.state.game = { ...this.state.game, ...updates };
    this.touch();
    this.logger.debug({ updates }, '🎮 Game context updated');
  }

  startGame(gameType: string, initialData?: Record<string, unknown>): void {
    applyStartGame(this.state, gameType, initialData);
    this.touch();
    this.logger.info({ gameType }, '🎮 Game started');
  }

  endGame(): void {
    this.state.game = { isActive: false };
    this.touch();
    this.logger.info('🎮 Game ended');
  }

  isGameActive(): boolean {
    return this.state.game.isActive;
  }

  setEmotionalContext(updates: Partial<EmotionalContext>): void {
    this.state.emotional = { ...this.state.emotional, ...updates, updatedAt: new Date() };
    this.touch();
    this.logger.debug({ updates }, '💭 Emotional context updated');
  }

  detectEmotion(emotion: EmotionalContext['emotions'][0]): void {
    if (applyDetectEmotion(this.state, emotion)) this.touch();
  }

  setUrgency(level: number): void {
    applyUrgency(this.state, level);
    this.touch();
  }

  setCurrentTopic(topic: string): void {
    applyTopicChange(this.state, topic);
    this.touch();
    this.logger.debug({ topic }, '📍 Topic changed');
  }

  deepenTopic(): void {
    applyDeepenTopic(this.state);
  }

  addCircleBackTopic(topic: string, reason: string): void {
    this.state.topic.pendingCircleBack.push({ topic, reason, mentionedAt: new Date() });
    this.touch();
    this.logger.debug({ topic, reason }, '🔄 Circle-back topic added');
  }

  getNextCircleBack(): { topic: string; reason: string } | null {
    const next = this.state.topic.pendingCircleBack.shift();
    return next ? { topic: next.topic, reason: next.reason } : null;
  }

  incrementTurn(): void {
    this.state.flow.turnCount++;
    this.state.flow.durationMinutes = Math.round(
      (Date.now() - this.state.startedAt.getTime()) / (1000 * 60)
    );
    evaluateWrapUpSignals(this.state);
    this.touch();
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
    evaluateWrapUpSignals(this.state);
    this.touch();
    this.logger.info('👋 User indicated they want to leave');
  }

  shouldWrapUp(): { should: boolean; reasons: string[] } {
    return { should: this.state.flow.suggestWrapUp, reasons: this.state.flow.wrapUpReasons };
  }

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

  recordToolCall(
    toolName: string,
    resultSummary?: string,
    options?: { success?: boolean; userRequest?: string }
  ): void {
    applyToolCallRecord(this.state, toolName, resultSummary, options);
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

  getToolHistory(limit = 5): ToolHistoryEntry[] {
    return this.state.toolExecution.history.slice(0, limit);
  }

  startToolExecution(toolId: string, expectedDurationMs?: number): void {
    this.state.toolExecution.toolInFlight = { toolId, startedAt: Date.now(), expectedDurationMs };
    this.touch();
    this.logger.debug({ toolId, expectedDurationMs }, '🔧 Tool execution started (in-flight)');
  }

  endToolExecution(): void {
    const ended = applyEndToolExecution(this.state);
    if (!ended) return;
    this.logger.debug(ended, '🔧 Tool execution ended');
    this.touch();
  }

  getToolInFlight(): ReturnType<typeof readToolInFlight> {
    return readToolInFlight(this.state);
  }

  suggestNextTools(toolNames: string[]): void {
    this.state.toolExecution.suggestedNextTools = toolNames;
    this.touch();
  }

  shouldAvoidTool(toolName: string): boolean {
    return this.state.toolExecution.recentlyUsedTools.includes(toolName);
  }

  private touch(): void {
    this.state.lastActivityAt = new Date();
    if (this.persistenceEnabled && registeredPersistHook) {
      registeredPersistHook(this);
    }
  }

  getSummaryForLLM(): string {
    return buildSummaryForLLM(this.state);
  }

  toJSON(): Record<string, unknown> {
    return serializeStateToJSON(this.state);
  }

  static fromJSON(data: Record<string, unknown>): ConversationStateManager {
    const manager = new ConversationStateManager(
      createSessionId(data.sessionId as string),
      createUserId(data.userId as string),
      data.agentId as string
    );
    manager.state = restoreStateFromJSON(data);
    return manager;
  }
}
