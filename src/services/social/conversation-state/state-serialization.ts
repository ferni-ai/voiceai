/**
 * Conversation State Serialization, Summary & Wrap-Up Helpers
 *
 * Pure helpers for LLM context summaries, Firestore payload normalization,
 * JSON round-tripping, and conversation wrap-up signal evaluation.
 *
 * @module services/social/conversation-state/state-serialization
 */

import type { SessionId, UserId } from '../../../types/branded.js';
import type { ConversationState, EmotionalContext, FlowContext } from '../conversation-state.js';

export function createInitialConversationState(
  sessionId: SessionId,
  userId: UserId,
  agentId: string,
  now: Date
): ConversationState {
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
    topic: {
      current: null,
      history: [],
      pendingCircleBack: [],
    },
    flow: {
      suggestWrapUp: false,
      wrapUpReasons: [],
      durationMinutes: 0,
      turnCount: 0,
      silenceDetected: false,
      userWantsToLeave: false,
    },
    user: {
      userId,
      keyMoments: [],
      preferences: new Map(),
      factsToRemember: [],
    },
    toolExecution: {
      suggestedNextTools: [],
      recentlyUsedTools: [],
      history: [],
    },
    game: {
      isActive: false,
    },
    startedAt: now,
    lastActivityAt: now,
  };
}

export function evaluateWrapUpSignals(
  flow: FlowContext,
  emotional: EmotionalContext
): { suggestWrapUp: boolean; wrapUpReasons: string[] } {
  const reasons: string[] = [];

  if (flow.durationMinutes > 30) {
    reasons.push('Long conversation (30+ minutes)');
  }
  if (flow.turnCount > 50) {
    reasons.push('Many turns (50+)');
  }
  if (flow.userWantsToLeave) {
    reasons.push('User indicated they need to go');
  }
  if (emotional.topicFatigue) {
    reasons.push('Topic fatigue detected');
  }

  return { suggestWrapUp: reasons.length > 0, wrapUpReasons: reasons };
}

export function formatConversationSummaryForLLM(state: Readonly<ConversationState>): string {
  const parts: string[] = [];

  if (state.user.name) {
    parts.push(`User: ${state.user.name}`);
  }
  if (state.emotional.emotions.length > 0) {
    parts.push(`Emotions: ${state.emotional.emotions.join(', ')}`);
  }
  if (state.emotional.urgency !== 3) {
    parts.push(`Urgency: ${state.emotional.urgency}/5`);
  }
  if (state.topic.current) {
    parts.push(`Current topic: ${state.topic.current}`);
  }
  if (state.user.keyMoments.length > 0) {
    parts.push(`Key moments: ${state.user.keyMoments.slice(-3).join('; ')}`);
  }

  parts.push(`Turn: ${state.flow.turnCount}, Duration: ${state.flow.durationMinutes}m`);

  if (state.flow.suggestWrapUp) {
    parts.push(`⚠️ Consider wrapping up: ${state.flow.wrapUpReasons.join(', ')}`);
  }

  return parts.join('\n');
}

export function serializeConversationState(
  state: Readonly<ConversationState>
): Record<string, unknown> {
  return {
    ...state,
    user: {
      ...state.user,
      preferences: Object.fromEntries(state.user.preferences),
    },
  };
}

export function buildFirestoreStateRecord(
  data: Record<string, unknown>,
  timestampKey: 'persistedAt' | 'archivedAt',
  timestampValue: unknown
): Record<string, unknown> {
  const emotional = data.emotional as Record<string, unknown>;
  return {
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
    [timestampKey]: timestampValue,
  };
}

export function hydrateConversationState(
  baseState: ConversationState,
  data: Record<string, unknown>
): ConversationState {
  const rawEmotional = data.emotional as ConversationState['emotional'];
  const rawTopic = data.topic as ConversationState['topic'];
  const rawUser = data.user as Omit<ConversationState['user'], 'preferences'> & {
    preferences?: Record<string, string>;
  };

  return {
    ...baseState,
    ...(data as Partial<ConversationState>),
    startedAt: new Date(data.startedAt as string | number | Date),
    lastActivityAt: new Date(data.lastActivityAt as string | number | Date),
    emotional: {
      ...rawEmotional,
      updatedAt: new Date(rawEmotional.updatedAt),
    },
    topic: {
      ...rawTopic,
      history: rawTopic.history.map((h) => ({
        ...h,
        startedAt: new Date(h.startedAt),
        endedAt: h.endedAt ? new Date(h.endedAt) : undefined,
      })),
      pendingCircleBack: rawTopic.pendingCircleBack.map((p) => ({
        ...p,
        mentionedAt: new Date(p.mentionedAt),
      })),
    },
    user: {
      ...rawUser,
      preferences: new Map(Object.entries(rawUser.preferences ?? {})),
    },
  };
}
