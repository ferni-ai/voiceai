/**
 * Cognitive Insights Types
 *
 * Data models, callbacks, and verbatim CSS token table for the
 * "What I've Learned" modal.
 *
 * @module cognitive-insights/types
 */

export interface CognitiveMemory {
  id: string;
  type: 'fact' | 'preference' | 'goal' | 'pattern' | 'relationship';
  content: string;
  confidence: number;
  source: string;
  learnedAt?: string; // omitted by the server when unknown
  personaId?: string;
}

export interface LearningPattern {
  id: string;
  pattern: string;
  frequency: number;
  examples: string[];
  category?:
    | 'timing'
    | 'communication'
    | 'engagement'
    | 'interests'
    | 'emotional'
    | 'relationship'
    | 'voice'
    | 'life'
    | 'goals'
    | 'knowledge'
    | 'preferences'
    | 'boundaries'
    | 'achievements'
    | 'continuity'
    | 'relationships';
}

export interface CognitiveInsightsData {
  memories: CognitiveMemory[];
  patterns: LearningPattern[];
  totalInteractions: number;
  superhumanInsights?: SuperhumanInsight[];
  temporalContext?: {
    isSpecialDate: boolean;
    specialDateInfo?: string;
    seasonalPattern?: string;
  };
  topicAbsences?: TopicAbsence[];
}

/**
 * Superhuman memory insight - proactive "better than human" intelligence
 */
export interface SuperhumanInsight {
  id: string;
  type:
    | 'date_reminder'
    | 'growth_celebration'
    | 'inside_joke'
    | 'topic_absence'
    | 'comfort_application';
  priority: 'high' | 'medium' | 'low';
  content: string;
  naturalPhrase: string;
  timing: 'greeting' | 'when_relevant' | 'closing' | 'anytime';
  tone: 'celebratory' | 'gentle' | 'curious' | 'warm' | 'supportive';
  generatedAt: string;
}

/**
 * Topic that has gone quiet
 */
export interface TopicAbsence {
  topic: string;
  lastMentioned: string;
  sessionsSince: number;
  suggestedApproach: 'gentle_check_in' | 'wait_for_them' | 'celebrate_resolution';
  prompt: string;
}

export interface CognitiveInsightsUICallbacks {
  onClose?: () => void;
  onDeleteMemory?: (memoryId: string) => void;
  onEditMemory?: (memoryId: string) => void;
}

export interface CognitiveCssTokens {
  textMuted: string;
  backdrop: string;
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  superhumanTint: string;
  personaPrimary: string;
  midnightSuperhumanTint: string;
  warningColor: string;
  midnightTextPrimary: string;
  midnightTextSecondary: string;
  midnightAccentSecondary: string;
  imp: string;
}
