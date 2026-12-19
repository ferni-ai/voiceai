/**
 * Conversation State Manager Class
 *
 * Manages per-session conversation state across emotional, topic, flow, user,
 * tool-execution, and game contexts, invoking an optional persistence hook on
 * state changes.
 *
 * @module services/social/conversation-state/state-manager
 */

import {
  createSessionId,
  createUserId,
  type SessionId,
  type UserId,
} from '../../../types/branded.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type {
  ConversationState,
  EmotionalContext,
  FlowContext,
  GameContext,
  ToolExecutionData,
  ToolHistoryEntry,
  TopicContext,
  UserContext,
} from '../conversation-state.js';
import * as stateCodec from './state-serialization.js';
import * as stateOps from './state-tool-tracking.js';

export type PersistCallback = (userId: string, manager: ConversationStateManager) => void;
let registeredPersistCallback: PersistCallback | null = null;
export function registerStatePersistCallback(callback: PersistCallback): void {
  registeredPersistCallback = callback;
}

export class ConversationStateManager {
  private state: ConversationState;
  private logger = getLogger();
  private persistenceEnabled = false;

  constructor(sessionId: SessionId, userId: UserId, agentId: string) {
    this.state = stateCodec.createInitialConversationState(sessionId, userId, agentId, new Date());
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
    this.state.game = stateOps.createActiveGameContext(gameType, initialData, new Date());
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

  setCurrentTopic(topic: string): void {
    stateOps.transitionCurrentTopic(this.state.topic, topic, new Date());
    this.touch();
    this.logger.debug({ topic }, '📍 Topic changed');
  }

  deepenTopic(): void {
    stateOps.advanceTopicDepth(this.state.topic);
  }

  addCircleBackTopic(topic: string, reason: string): void {
    this.state.topic.pendingCircleBack.push({ topic, reason, mentionedAt: new Date() });
    this.touch();
    this.logger.debug({ topic, reason }, '🔄 Circle-back topic added');
  }

  getNextCircleBack(): { topic: string; reason: string } | null {
    return stateOps.shiftCircleBackTopic(this.state.topic);
  }

  incrementTurn(): void {
    this.state.flow.turnCount++;
    this.state.flow.durationMinutes = Math.round(
      (Date.now() - this.state.startedAt.getTime()) / (1000 * 60)
    );
    this.checkWrapUpSignals();
    this.touch();
  }

  private checkWrapUpSignals(): void {
    const signals = stateCodec.evaluateWrapUpSignals(this.state.flow, this.state.emotional);
    this.state.flow.suggestWrapUp = signals.suggestWrapUp;
    this.state.flow.wrapUpReasons = signals.wrapUpReasons;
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
    const historyLength = stateOps.recordToolCallInState(
      this.state.toolExecution,
      toolName,
      resultSummary,
      options,
      Date.now()
    );
    this.touch();
    this.logger.debug(
      { toolName, success: options?.success ?? true, historyLength },
      '🔧 Tool call recorded with history'
    );
  }

  getToolHistory(limit = 5): ToolHistoryEntry[] {
    return this.state.toolExecution.history.slice(0, limit);
  }

  startToolExecution(toolId: string, expectedDurationMs?: number): void {
    stateOps.startToolInFlight(this.state.toolExecution, toolId, expectedDurationMs, Date.now());
    this.touch();
    this.logger.debug({ toolId, expectedDurationMs }, '🔧 Tool execution started (in-flight)');
  }

  endToolExecution(): void {
    const completed = stateOps.endToolInFlight(this.state.toolExecution, Date.now());
    if (completed) {
      this.logger.debug(completed, '🔧 Tool execution ended');
      this.touch();
    }
  }

  getToolInFlight(): ReturnType<typeof stateOps.readToolInFlight> {
    return stateOps.readToolInFlight(this.state.toolExecution, Date.now());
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
    if (this.persistenceEnabled && registeredPersistCallback) {
      registeredPersistCallback(this.state.userId, this);
    }
  }

  getSummaryForLLM(): string {
    return stateCodec.formatConversationSummaryForLLM(this.state);
  }

  toJSON(): Record<string, unknown> {
    return stateCodec.serializeConversationState(this.state);
  }

  static fromJSON(data: Record<string, unknown>): ConversationStateManager {
    const manager = new ConversationStateManager(
      createSessionId(data.sessionId as string),
      createUserId(data.userId as string),
      data.agentId as string
    );
    manager.state = stateCodec.hydrateConversationState(manager.state, data);
    return manager;
  }
}
