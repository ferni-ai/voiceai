/**
 * Conversation state types and their defaults, moved unchanged from conversation-state.ts.
 *
 * @module services/social/conversation-state/state-types
 */

import type { SessionId, UserId } from '../../../types/branded.js';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Emotional context for conversation
 */
export interface EmotionalContext {
  /** Overall sentiment */
  sentiment: 'positive' | 'neutral' | 'negative' | 'mixed';

  /** Detected emotional states (can be multiple) */
  emotions: Array<
    'happy' | 'excited' | 'calm' | 'anxious' | 'frustrated' | 'sad' | 'confused' | 'grateful'
  >;

  /** Urgency level (1-5, where 5 is most urgent) */
  urgency: number;

  /** User appears fatigued with topic */
  topicFatigue: boolean;

  /** Confidence in this assessment (0-1) */
  confidence: number;

  /** When this was last updated */
  updatedAt: Date;
}

/**
 * Topic being discussed
 */
export interface TopicContext {
  /** Current main topic */
  current: string | null;

  /** Previous topics in this conversation */
  history: Array<{
    topic: string;
    startedAt: Date;
    endedAt?: Date;
    depth: 'shallow' | 'moderate' | 'deep';
  }>;

  /** Topics to circle back to */
  pendingCircleBack: Array<{
    topic: string;
    reason: string;
    mentionedAt: Date;
  }>;
}

/**
 * Conversation flow signals
 */
export interface FlowContext {
  /** Suggest wrapping up the conversation */
  suggestWrapUp: boolean;

  /** Reasons for wrap-up suggestion */
  wrapUpReasons: string[];

  /** Time in conversation (minutes) */
  durationMinutes: number;

  /** Turn count */
  turnCount: number;

  /** Long silence detected */
  silenceDetected: boolean;

  /** User indicated they need to go */
  userWantsToLeave: boolean;
}

/**
 * User facts known in this conversation
 */
export interface UserContext {
  /** User's name (if known) */
  name?: string;

  /** User ID (branded type for type safety) */
  userId: UserId;

  /** Key moments from this conversation */
  keyMoments: string[];

  /** Preferences expressed */
  preferences: Map<string, string>;

  /** Facts to remember */
  factsToRemember: Array<{
    fact: string;
    category: 'personal' | 'financial' | 'emotional' | 'goal' | 'preference';
    importance: 'low' | 'medium' | 'high';
  }>;
}

/**
 * A single tool execution record for history tracking
 * Enables "what did you just do?" queries from users
 */
export interface ToolHistoryEntry {
  /** Tool ID that was called */
  toolId: string;
  /** Human-readable result summary */
  result: string;
  /** Whether the tool succeeded */
  success: boolean;
  /** User's original request that triggered this tool */
  userRequest?: string;
  /** Timestamp of execution */
  timestamp: number;
}

/**
 * Tool execution context (passed to tools)
 */
export interface ToolExecutionData {
  /** Last tool that was called */
  lastToolCalled?: string;

  /** Last tool's result summary */
  lastToolResult?: string;

  /** Suggested next tools */
  suggestedNextTools: string[];

  /** Tools to avoid (recently used) */
  recentlyUsedTools: string[];

  /**
   * History of recent tool executions (last 10)
   * Enables LLM to answer "what did you just do?" and track actions
   *
   * CRITICAL: This solves the "LLM doesn't know what it just did" gap
   * by maintaining a persistent history of tool executions.
   */
  history: ToolHistoryEntry[];

  /**
   * Currently executing tool (in-flight state)
   * P0-#4 fix: LLM needs to know when a tool is running to avoid speaking over it
   */
  toolInFlight?: {
    toolId: string;
    startedAt: number;
    /** Expected completion time based on tool type */
    expectedDurationMs?: number;
  };
}

/**
 * 🎮 Game context for active games
 */
export interface GameContext {
  /** Whether a game is currently active */
  isActive: boolean;

  /** Type of game being played */
  gameType?: string;

  /** Current round number */
  currentRound?: number;

  /** Current score */
  score?: number;

  /** Whether user is in the middle of answering */
  awaitingAnswer?: boolean;

  /** Game-specific data for context */
  gameData?: Record<string, unknown>;

  /** When the game started */
  startedAt?: Date;
}

/**
 * Complete conversation state
 */
export interface ConversationState {
  // Identity (branded types for type safety)
  sessionId: SessionId;
  userId: UserId;
  agentId: string;

  // Contexts
  emotional: EmotionalContext;
  topic: TopicContext;
  flow: FlowContext;
  user: UserContext;
  toolExecution: ToolExecutionData;
  game: GameContext;

  // Timestamps
  startedAt: Date;
  lastActivityAt: Date;
}

// ============================================================================
// DEFAULT VALUES
// ============================================================================

function createDefaultEmotionalContext(): EmotionalContext {
  return {
    sentiment: 'neutral',
    emotions: [],
    urgency: 3,
    topicFatigue: false,
    confidence: 0.5,
    updatedAt: new Date(),
  };
}

function createDefaultTopicContext(): TopicContext {
  return {
    current: null,
    history: [],
    pendingCircleBack: [],
  };
}

function createDefaultFlowContext(): FlowContext {
  return {
    suggestWrapUp: false,
    wrapUpReasons: [],
    durationMinutes: 0,
    turnCount: 0,
    silenceDetected: false,
    userWantsToLeave: false,
  };
}

function createDefaultUserContext(userId: UserId): UserContext {
  return {
    userId,
    keyMoments: [],
    preferences: new Map(),
    factsToRemember: [],
  };
}

function createDefaultToolExecutionData(): ToolExecutionData {
  return {
    suggestedNextTools: [],
    recentlyUsedTools: [],
    history: [],
  };
}

function createDefaultGameContext(): GameContext {
  return {
    isActive: false,
  };
}

export {
  createDefaultEmotionalContext,
  createDefaultFlowContext,
  createDefaultGameContext,
  createDefaultToolExecutionData,
  createDefaultTopicContext,
  createDefaultUserContext,
};
