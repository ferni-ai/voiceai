/**
 * Conversation State Tool-Execution Helpers
 *
 * Pure state-mutation helpers for recording tool history, in-flight tool
 * tracking, and recency-based tool avoidance on ToolExecutionData.
 *
 * @module services/social/conversation-state/state-tool-tracking
 */

import type {
  GameContext,
  ToolExecutionData,
  ToolHistoryEntry,
  TopicContext,
} from '../conversation-state.js';

export function createActiveGameContext(
  gameType: string,
  initialData: Record<string, unknown> | undefined,
  now: Date
): GameContext {
  return {
    isActive: true,
    gameType,
    currentRound: 1,
    score: 0,
    awaitingAnswer: false,
    gameData: initialData,
    startedAt: now,
  };
}

export function transitionCurrentTopic(topicCtx: TopicContext, topic: string, now: Date): void {
  if (topicCtx.current && topicCtx.history.length > 0) {
    const lastTopic = topicCtx.history[topicCtx.history.length - 1];
    if (!lastTopic.endedAt) lastTopic.endedAt = now;
  }
  topicCtx.current = topic;
  topicCtx.history.push({ topic, startedAt: now, depth: 'shallow' });
}

export function advanceTopicDepth(topicCtx: TopicContext): void {
  if (topicCtx.history.length === 0) return;
  const current = topicCtx.history[topicCtx.history.length - 1];
  if (current.depth === 'shallow') {
    current.depth = 'moderate';
  } else if (current.depth === 'moderate') {
    current.depth = 'deep';
  }
}

export function shiftCircleBackTopic(
  topicCtx: TopicContext
): { topic: string; reason: string } | null {
  const next = topicCtx.pendingCircleBack.shift();
  return next ? { topic: next.topic, reason: next.reason } : null;
}

export function recordToolCallInState(
  toolExecution: ToolExecutionData,
  toolName: string,
  resultSummary: string | undefined,
  options: { success?: boolean; userRequest?: string } | undefined,
  nowMs: number
): number {
  toolExecution.lastToolCalled = toolName;
  toolExecution.lastToolResult = resultSummary;

  toolExecution.recentlyUsedTools.unshift(toolName);
  if (toolExecution.recentlyUsedTools.length > 5) {
    toolExecution.recentlyUsedTools.pop();
  }

  const historyEntry: ToolHistoryEntry = {
    toolId: toolName,
    result: resultSummary || 'Completed',
    success: options?.success ?? true,
    userRequest: options?.userRequest,
    timestamp: nowMs,
  };
  toolExecution.history.unshift(historyEntry);
  if (toolExecution.history.length > 10) {
    toolExecution.history.pop();
  }

  return toolExecution.history.length;
}

export function startToolInFlight(
  toolExecution: ToolExecutionData,
  toolId: string,
  expectedDurationMs: number | undefined,
  nowMs: number
): void {
  toolExecution.toolInFlight = {
    toolId,
    startedAt: nowMs,
    expectedDurationMs,
  };
}

export function endToolInFlight(
  toolExecution: ToolExecutionData,
  nowMs: number
): { toolId: string; durationMs: number } | null {
  const current = toolExecution.toolInFlight;
  if (!current) return null;
  const durationMs = nowMs - current.startedAt;
  toolExecution.toolInFlight = undefined;
  return { toolId: current.toolId, durationMs };
}

export function readToolInFlight(
  toolExecution: ToolExecutionData,
  nowMs: number
): {
  toolId: string;
  startedAt: number;
  elapsedMs: number;
  expectedDurationMs?: number;
} | null {
  const inFlight = toolExecution.toolInFlight;
  if (!inFlight) return null;
  return {
    toolId: inFlight.toolId,
    startedAt: inFlight.startedAt,
    elapsedMs: nowMs - inFlight.startedAt,
    expectedDurationMs: inFlight.expectedDurationMs,
  };
}
