/**
 * Conversation State types.
 *
 * @module services/social/conversation-state/types
 */

import type { SessionId, UserId } from '../../../types/branded.js';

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
