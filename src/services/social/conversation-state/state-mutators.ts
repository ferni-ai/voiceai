/**
 * Pure state-mutation helpers for topic, flow, and tool execution tracking.
 *
 * @module services/social/conversation-state/state-mutators
 */

import type { SessionId, UserId } from '../../../types/branded.js';
import type { ConversationState, EmotionalContext, ToolHistoryEntry } from './types.js';

export function createInitialConversationState(
  sessionId: SessionId,
  userId: UserId,
  agentId: string
): ConversationState {
  const now = new Date();
  return {
    sessionId,
    userId,
    agentId,
    emotional: {
      sentiment: 'neutral',
      emotions: [],
      urgency: 3,
      topicFatigue: false,
      confidence: 0.5,
      updatedAt: now,
    },
    topic: { current: null, history: [], pendingCircleBack: [] },
    flow: {
      suggestWrapUp: false,
      wrapUpReasons: [],
      durationMinutes: 0,
      turnCount: 0,
      silenceDetected: false,
      userWantsToLeave: false,
    },
    user: { userId, keyMoments: [], preferences: new Map(), factsToRemember: [] },
    toolExecution: { suggestedNextTools: [], recentlyUsedTools: [], history: [] },
    game: { isActive: false },
    startedAt: now,
    lastActivityAt: now,
  };
}

export function applyDetectEmotion(
  state: ConversationState,
  emotion: EmotionalContext['emotions'][0]
): boolean {
  if (state.emotional.emotions.includes(emotion)) return false;
  state.emotional.emotions.push(emotion);
  state.emotional.updatedAt = new Date();
  return true;
}

export function applyUrgency(state: ConversationState, level: number): void {
  state.emotional.urgency = Math.max(1, Math.min(5, level));
  state.emotional.updatedAt = new Date();
}

export function applyEndToolExecution(
  state: ConversationState
): { toolId: string; durationMs: number } | null {
  const inFlight = state.toolExecution.toolInFlight;
  if (!inFlight) return null;
  const durationMs = Date.now() - inFlight.startedAt;
  state.toolExecution.toolInFlight = undefined;
  return { toolId: inFlight.toolId, durationMs };
}

export function applyStartGame(
  state: ConversationState,
  gameType: string,
  initialData?: Record<string, unknown>
): void {
  state.game = {
    isActive: true,
    gameType,
    currentRound: 1,
    score: 0,
    awaitingAnswer: false,
    gameData: initialData,
    startedAt: new Date(),
  };
}

export function applyTopicChange(state: ConversationState, topic: string): void {
  if (state.topic.current !== null && state.topic.history.length > 0) {
    const lastTopic = state.topic.history[state.topic.history.length - 1];
    if (!lastTopic.endedAt) lastTopic.endedAt = new Date();
  }
  state.topic.current = topic;
  state.topic.history.push({ topic, startedAt: new Date(), depth: 'shallow' });
}

export function applyDeepenTopic(state: ConversationState): void {
  if (state.topic.history.length === 0) return;
  const current = state.topic.history[state.topic.history.length - 1];
  if (current.depth === 'shallow') current.depth = 'moderate';
  else if (current.depth === 'moderate') current.depth = 'deep';
}

export function evaluateWrapUpSignals(state: ConversationState): void {
  const reasons: string[] = [];
  if (state.flow.durationMinutes > 30) reasons.push('Long conversation (30+ minutes)');
  if (state.flow.turnCount > 50) reasons.push('Many turns (50+)');
  if (state.flow.userWantsToLeave) reasons.push('User indicated they need to go');
  if (state.emotional.topicFatigue) reasons.push('Topic fatigue detected');
  state.flow.suggestWrapUp = reasons.length > 0;
  state.flow.wrapUpReasons = reasons;
}

export function applyToolCallRecord(
  state: ConversationState,
  toolName: string,
  resultSummary?: string,
  options?: { success?: boolean; userRequest?: string }
): void {
  state.toolExecution.lastToolCalled = toolName;
  state.toolExecution.lastToolResult = resultSummary;

  state.toolExecution.recentlyUsedTools.unshift(toolName);
  if (state.toolExecution.recentlyUsedTools.length > 5) {
    state.toolExecution.recentlyUsedTools.pop();
  }

  const historyEntry: ToolHistoryEntry = {
    toolId: toolName,
    result: resultSummary ?? 'Completed',
    success: options?.success ?? true,
    userRequest: options?.userRequest,
    timestamp: Date.now(),
  };
  state.toolExecution.history.unshift(historyEntry);
  if (state.toolExecution.history.length > 10) {
    state.toolExecution.history.pop();
  }
}

export function readToolInFlight(state: Readonly<ConversationState>): {
  toolId: string;
  startedAt: number;
  elapsedMs: number;
  expectedDurationMs?: number;
} | null {
  const inFlight = state.toolExecution.toolInFlight;
  if (!inFlight) return null;
  return {
    toolId: inFlight.toolId,
    startedAt: inFlight.startedAt,
    elapsedMs: Date.now() - inFlight.startedAt,
    expectedDurationMs: inFlight.expectedDurationMs,
  };
}
