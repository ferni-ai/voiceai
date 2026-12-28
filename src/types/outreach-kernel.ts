/**
 * Shared L2 kernel types for outreach triggers, priorities, types, and channels.
 *
 * Lives in L2 (`src/types/`) so L3 domain services (coaching, conversation-thread, etc.)
 * can depend on outreach contract types without importing upward into L4 `services/outreach/`.
 *
 * @module types/outreach-kernel
 */

// ============================================================================
// TRIGGER TYPES
// ============================================================================

export type OutreachTriggerType =
  // Task-driven triggers
  | 'commitment_check' // User said they'd do something
  | 'goal_milestone' // Progress toward a goal
  | 'streak_at_risk' // About to break a streak
  | 'streak_celebration' // Hit a streak milestone (7, 30, 100 days)
  | 'goal_progress' // Making progress toward goal (80% there)
  | 'habit_check' // Routine/habit check-in
  | 'appointment_reminder' // Upcoming appointment
  | 'event_countdown' // Event approaching
  | 'milestone_approaching' // Life milestone coming up

  // Emotional triggers
  | 'emotional_support' // Detected stress/struggle
  | 'celebration' // Achievement unlocked
  | 'concern_check' // Follow up on something concerning

  // Connection triggers
  | 'reengagement' // Haven't heard from user
  | 'thinking_of_you' // Random kindness
  | 'follow_up' // Explicit follow-up request
  | 'accountability' // Agreed accountability check
  | 'personal_share' // User wants to share Ferni with someone
  | 'check_in' // General check-in

  // GROUP OUTREACH triggers (multiple personas)
  | 'team_insight' // Multiple personas share insights
  | 'collaborative_support' // Team support for tough situations
  | 'planning' // Team helps with planning (Maya + Jordan)
  | 'team_roundtable' // Voice call with multiple personas

  // Onboarding triggers (first 14 days)
  | 'onboarding_welcome' // Day 1: Welcome and invitation to explore
  | 'onboarding_nextday' // Day 2: "How was it?" check
  | 'onboarding_topic_deepdive' // Days 3-5: Go deeper on a topic from first convo
  | 'onboarding_first_week' // Day 7: First week reflection
  | 'onboarding_momentum' // Days 8-10: Momentum/habit building nudge
  | 'onboarding_two_week' // Day 14: Two-week celebration/commitment

  // Content triggers
  | 'content_share' // Relevant content found
  | 'insight_discovery' // AI noticed something helpful

  // Trust system triggers ("Better than Human")
  | 'growth_reflection' // Notice and reflect user evolution
  | 'shared_memory' // Callback to shared experiences (songs, jokes)

  // Pattern-based triggers ("Better than Human")
  | 'pattern_acknowledgment' // "Mondays seem hard for you"
  | 'life_rhythm_prediction' // Deep understanding: predicted low mood/energy

  // Time-based triggers
  | 'scheduled' // User requested specific time
  | 'seasonal' // Holiday/season check-in
  | 'anniversary'; // Relationship milestone (30 days, 100 conversations)

export type OutreachPriority = 'low' | 'medium' | 'high' | 'urgent';

// ============================================================================
// OUTREACH USER CONTEXT & CHANNELS
// ============================================================================

export interface OutreachUserContext {
  userId: string;
  name?: string;
  preferredName?: string;

  // Relationship context
  daysSinceSignup: number;
  conversationCount?: number; // unknown: countLine() omits it, never state a guess
  lastConversationDate?: Date;
  engagementLevel: 'high' | 'medium' | 'low' | 'silent';

  // What we know about them
  primaryConcerns?: string[];
  recentTopics?: string[];
  upcomingEvents?: Array<{ event: string; date: Date }>;
  milestonesReached?: string[];

  // Emotional context
  lastMood?: string;
  emotionalPatterns?: string[];

  // Boundaries (what NOT to mention)
  boundaries?: string[];

  // Preferred persona
  preferredPersona?: string;
}

export type UserContext = OutreachUserContext;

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
