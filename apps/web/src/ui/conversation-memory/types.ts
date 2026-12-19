/**
 * Conversation Memory Browser Types
 *
 * Shared data models, callbacks, and verbatim CSS token table for the
 * conversation memory modal.
 *
 * @module conversation-memory/types
 */

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface Conversation {
  id: string;
  startedAt: string;
  endedAt?: string;
  summary?: string;
  topics: string[];
  turnCount: number;
  voiceVerified: boolean;
  turns?: ConversationTurn[];
}

export interface ConversationMemory {
  hasMemory: boolean;
  totalConversations: number;
  totalDuration?: number;
  firstConversation?: string;
  topics?: string[];
  rememberedDetails?: string[];
}

export interface ConversationContext {
  recentTopics: string[];
  unfinishedThreads: string[];
  rememberedDetails: string[];
  suggestedFollowUps: string[];
}

export interface ConversationMemoryCallbacks {
  onConversationSelect?: (conversation: Conversation) => void;
  onTopicSelect?: (topic: string) => void;
}

export interface MemoryCssTokens {
  backdrop: string;
  bgElevated: string;
  borderSubtle: string;
  shadowDark: string;
  peter: string;
  textPrimary: string;
  textSecondary: string;
  bgSubtle05: string;
  bgHover10: string;
  bgSubtle03: string;
  borderSubtle15: string;
  searchFocusShadow: string;
  textMuted: string;
  bgHover06: string;
  selectedBg: string;
  personaTint: string;
  detailIconBg: string;
  skeletonBgA: string;
  skeletonBgB: string;
  demoGradA: string;
  personaPrimary: string;
  personaSecondary: string;
  durNormal: string;
  durSlow: string;
  durFast: string;
  durSpin: string;
  durShimmer: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs15: string;
  fs16: string;
  fs24: string;
  fs48: string;
}
