/**
 * Semantic Message System Types
 *
 * @module services/outreach/semantic-message/types
 */

import type { RelationshipStage } from '../persona-voice-generator.js';

export type MessageIntent =
  | 'morning_greeting'
  | 'evening_greeting'
  | 'general_greeting'
  | 'express_love'
  | 'express_missing'
  | 'thinking_of_you'
  | 'check_in'
  | 'birthday_wish'
  | 'congratulations'
  | 'sympathy'
  | 'encouragement'
  | 'gratitude'
  | 'apology'
  | 'good_news'
  | 'just_because'
  | 'custom';

export interface TimeContext {
  timeOfDay: 'early_morning' | 'morning' | 'afternoon' | 'evening' | 'night' | 'late_night';
  dayOfWeek: string;
  isWeekend: boolean;
  season: 'spring' | 'summer' | 'fall' | 'winter';
  isHolidaySeason: boolean;
  specialDay?: string;
}

export interface RelationshipContext {
  contactName: string;
  relationship: string;
  stage: RelationshipStage;
  nickname?: string;
  preferredGreeting?: string;
  preferredClosing?: string;
  typicalTone?: 'casual' | 'warm' | 'playful' | 'formal';
  usesTermsOfEndearment?: boolean;
  typicalMessageLength?: 'brief' | 'medium' | 'long';
}

export interface CommunicationStyle {
  userId: string;
  contactId?: string;
  greetingPatterns: string[];
  closingPatterns: string[];
  fillerWords: string[];
  expressionStyle: 'direct' | 'storytelling' | 'emotional' | 'casual';
  usesEmoji: boolean;
  endearments: string[];
  petNames: string[];
  typicalCallTimes: string[];
  preferredDuration: 'quick' | 'medium' | 'long';
}

export interface MemoryContext {
  recentTopics?: string[];
  recentWins?: string[];
  currentStruggles?: string[];
  upcomingEvents?: string[];
  lastContactDate?: Date;
  lastConversationSummary?: string;
  unfinishedThreads?: string[];
  promisesMade?: string[];
  promisesReceived?: string[];
}

export interface SemanticMessageContext {
  originalRequest: string;
  intent: MessageIntent;
  sender: {
    userId: string;
    userName: string;
    preferredName?: string;
  };
  recipient: RelationshipContext;
  time: TimeContext;
  memory?: MemoryContext;
  communicationStyle?: CommunicationStyle;
  isVoicemail: boolean;
  targetLength?: 'brief' | 'medium' | 'long';
}

export interface SemanticMessage {
  message: string;
  ssmlMessage: string;
  components: {
    opening: string;
    transition?: string;
    mainMessage: string;
    personalTouch?: string;
    close: string;
  };
  metadata: {
    intent: MessageIntent;
    relationshipStage: RelationshipStage;
    generationType: 'semantic' | 'llm' | 'hybrid';
    componentsUsed: string[];
  };
}
