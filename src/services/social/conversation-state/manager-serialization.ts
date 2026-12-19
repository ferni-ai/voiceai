/**
 * Conversation state serialization and LLM summary helpers.
 *
 * @module services/social/conversation-state/manager-serialization
 */

import type { ConversationState } from './types.js';

export function buildSummaryForLLM(state: Readonly<ConversationState>): string {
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

export function serializeStateToJSON(state: Readonly<ConversationState>): Record<string, unknown> {
  return {
    ...state,
    user: {
      ...state.user,
      preferences: Object.fromEntries(state.user.preferences),
    },
  };
}

interface SerializedTopicHistoryItem {
  topic: string;
  startedAt: string | number | Date;
  endedAt?: string | number | Date;
  depth: 'shallow' | 'moderate' | 'deep';
}

interface SerializedCircleBackItem {
  topic: string;
  reason: string;
  mentionedAt: string | number | Date;
}

interface SerializedConversationState {
  sessionId: ConversationState['sessionId'];
  userId: ConversationState['userId'];
  agentId: string;
  startedAt: string | number | Date;
  lastActivityAt: string | number | Date;
  emotional: Omit<ConversationState['emotional'], 'updatedAt'> & {
    updatedAt: string | number | Date;
  };
  topic: {
    current: string | null;
    history: SerializedTopicHistoryItem[];
    pendingCircleBack: SerializedCircleBackItem[];
  };
  flow: ConversationState['flow'];
  user: Omit<ConversationState['user'], 'preferences'> & {
    preferences?: Record<string, string>;
  };
  toolExecution: ConversationState['toolExecution'];
  game: ConversationState['game'];
}

export function restoreStateFromJSON(data: Record<string, unknown>): ConversationState {
  const ref: unknown = data;
  const raw = ref as SerializedConversationState;

  return {
    ...raw,
    startedAt: new Date(raw.startedAt),
    lastActivityAt: new Date(raw.lastActivityAt),
    emotional: {
      ...raw.emotional,
      updatedAt: new Date(raw.emotional.updatedAt),
    },
    topic: {
      ...raw.topic,
      history: raw.topic.history.map((h) => ({
        ...h,
        startedAt: new Date(h.startedAt),
        endedAt: h.endedAt !== undefined ? new Date(h.endedAt) : undefined,
      })),
      pendingCircleBack: raw.topic.pendingCircleBack.map((p) => ({
        ...p,
        mentionedAt: new Date(p.mentionedAt),
      })),
    },
    user: {
      ...raw.user,
      preferences: new Map(Object.entries(raw.user.preferences ?? {})),
    },
  };
}
