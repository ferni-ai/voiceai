/**
 * Shared types for persona outreach voices and personalization.
 *
 * @module services/outreach/engagement/outreach-voice-types
 */

import type { AgentId } from '../../agent-bus.js';

export type OutreachChannel = 'sms' | 'email' | 'call' | 'voice_message' | 'push';

export type OutreachTone =
  'celebratory' | 'supportive' | 'encouraging' | 'casual' | 'informative' | 'urgent';

type EngagementRelationshipStage = 'new' | 'building' | 'established' | 'deep';
export type { EngagementRelationshipStage as RelationshipStage };

export interface PersonaOutreachVoice {
  personaId: AgentId;
  displayName: string;
  tone: {
    default: string;
    energy: 'calm' | 'warm' | 'enthusiastic' | 'grounded';
    formality: 'casual' | 'friendly' | 'professional';
  };
  signaturePhrases: {
    greeting: string[];
    thinkingOfYou: string[];
    celebration: string[];
    encouragement: string[];
    closing: string[];
  };
  textStyle: {
    length: 'short' | 'medium' | 'long';
    emojiUse: 'none' | 'minimal' | 'moderate' | 'expressive';
    preferredEmoji: string[];
  };
  emailStyle: {
    tone: string;
    structure: string;
    signature: string;
  };
  callStyle: {
    opening: string;
    pacing: string;
    allowsSilence: boolean;
    voicemailStyle: string;
  };
  naturalTopics: string[];
  avoidTopics: string[];
}

export interface OutreachContext {
  userId: string;
  userName: string;
  preferredName?: string;
  relationshipStage: EngagementRelationshipStage;
  trigger: {
    type: string;
    reason: string;
    urgency: 'low' | 'medium' | 'high' | 'urgent';
  };
  context: {
    recentTopics?: string[];
    recentWins?: string[];
    currentStruggles?: string[];
    upcomingEvents?: string[];
    emotionalState?: string;
    lastConversationSummary?: string;
  };
  commitment?: string;
  milestone?: string;
  goal?: string;
  event?: string;
}

export interface GeneratedOutreach {
  channel: OutreachChannel;
  persona: AgentId;
  message: string;
  subject?: string;
  voicemailMessage?: string;
  tone: OutreachTone;
  metadata: {
    relationshipStage: EngagementRelationshipStage;
    triggerType: string;
    generatedAt: Date;
  };
}
