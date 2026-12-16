/**
 * Shared L2 kernel types for outreach triggers, priorities, types, and channels.
 *
 * Lives in L2 (`src/types/`) so L3 domain services (coaching, conversation-thread, etc.)
 * can depend on outreach contract types without importing upward into L4 `services/outreach/`.
 *
 * @module types/outreach-kernel
 */

export type OutreachTriggerType =
  | 'commitment_check'
  | 'goal_milestone'
  | 'streak_at_risk'
  | 'streak_celebration'
  | 'goal_progress'
  | 'habit_check'
  | 'appointment_reminder'
  | 'event_countdown'
  | 'milestone_approaching'
  | 'emotional_support'
  | 'celebration'
  | 'concern_check'
  | 'reengagement'
  | 'thinking_of_you'
  | 'follow_up'
  | 'accountability'
  | 'personal_share'
  | 'check_in'
  | 'team_insight'
  | 'collaborative_support'
  | 'planning'
  | 'team_roundtable'
  | 'onboarding_welcome'
  | 'onboarding_nextday'
  | 'onboarding_topic_deepdive'
  | 'onboarding_first_week'
  | 'onboarding_momentum'
  | 'onboarding_two_week'
  | 'content_share'
  | 'insight_discovery'
  | 'growth_reflection'
  | 'shared_memory'
  | 'pattern_acknowledgment'
  | 'life_rhythm_prediction'
  | 'scheduled'
  | 'seasonal'
  | 'anniversary';

export type OutreachPriority = 'low' | 'medium' | 'high' | 'urgent';

export type OutreachType =
  | 'welcome_followup'
  | 'next_day_check'
  | 'topic_deepdive'
  | 'first_week_reflection'
  | 'momentum_check'
  | 'two_week_celebration'
  | 'thinking_of_you'
  | 'habit_nudge'
  | 'win_celebration'
  | 'setback_support'
  | 'reengagement_gentle'
  | 'reengagement_warmth'
  | 'life_event_followup';

export type OutreachChannel = 'sms' | 'email' | 'voice_call' | 'push' | 'in_app';

export interface OutreachUserContext {
  userId: string;
  name?: string;
  preferredName?: string;
  daysSinceSignup: number;
  conversationCount?: number;
  lastConversationDate?: Date;
  engagementLevel: 'high' | 'medium' | 'low' | 'silent';
  primaryConcerns?: string[];
  recentTopics?: string[];
  upcomingEvents?: Array<{ event: string; date: Date }>;
  milestonesReached?: string[];
  lastMood?: string;
  emotionalPatterns?: string[];
  boundaries?: string[];
  preferredPersona?: string;
}

export type UserContext = OutreachUserContext;
