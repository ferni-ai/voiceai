/**
 * Proactive Coaching Types
 *
 * Shared types for proactive coaching triggers, messages, detection context,
 * and scheduled follow-ups.
 */

export type ProactiveTriggerType =
  | 'silence_check_in' // Haven't heard from them
  | 'streak_at_risk' // Streak might break today
  | 'streak_milestone' // Hit 7, 14, 21, 30, 66 days
  | 'challenge_reminder' // Active challenge needs attention
  | 'challenge_milestone' // Week complete, halfway, etc.
  | 'pattern_detected' // Noticed a pattern (good or bad)
  | 'mood_trend' // Declining mood/energy trend
  | 'level_up_ready' // Ready to advance to next level
  | 'life_transition_check' // Check in on major life change
  | 'celebration_due' // Achievement deserves recognition
  | 'encouragement_needed' // Multiple struggles detected
  | 'accountability_reminder' // For Obligers especially
  | 'weekly_reflection_due' // Time for weekly review
  | 'habit_anniversary' // 30, 90, 180, 365 days of a habit
  | 'comeback_opportunity' // Good time to restart after break
  // Life Coaching Domain Triggers
  | 'loneliness_check_in' // Check in when signs of isolation detected
  | 'social_win_celebration' // Celebrate social connection wins
  | 'belonging_milestone' // Progress in finding community
  | 'conversation_follow_up' // Check how a difficult conversation went
  | 'boundary_check_in' // Check how a set boundary is holding
  | 'rebuilding_milestone' // Celebrate progress on second chance journey
  | 'fresh_start_anniversary' // Anniversary of a fresh start
  | 'transition_stage_shift' // Moving to new stage of life transition
  // Quiet Growth Domain Triggers
  | 'rest_permission_needed' // Detect signs of burnout or pushing too hard
  | 'plateau_celebration' // Celebrate maintaining gains (anti-hustle)
  | 'seasonal_transition' // Seasonal wisdom during equinoxes/solstices
  | 'enough_for_today' // Remind them they've done enough
  | 'gentle_pace_check'; // Check if they're rushing unnecessarily

export interface ProactiveTrigger {
  id: string;
  type: ProactiveTriggerType;
  userId: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  habitId?: string;
  challengeId?: string;
  data: Record<string, unknown>;
  detectedAt: Date;
  message: ProactiveMessage;
  dismissed: boolean;
  actedOn: boolean;
}

export interface ProactiveMessage {
  opener: string; // The hook/opening line
  body: string; // Main message
  question?: string; // Engaging question
  actionSuggestion?: string; // What they could do
  tone: 'warm' | 'celebratory' | 'gentle' | 'encouraging' | 'curious';
}

export interface DetectionContext {
  userId: string;
  tendency?: string; // Four Tendencies
  lifeStage?: string;
  lastActivity?: Date;
  activeHabits: Array<{
    id: string;
    name: string;
    currentStreak: number;
    lastCompletion?: Date;
    level: number;
    successRate: number;
  }>;
  activeChallenge?: {
    id: string;
    type: string;
    currentDay: number;
    completedDays: number;
  };
  recentMoods: Array<{
    mood: string;
    energy: string;
    date: Date;
  }>;
  weeklyReflectionsDue: boolean;
}

export interface ScheduledFollowUp {
  id: string;
  reason: string;
  date: string;
  habitId?: string;
  priority: string;
  completed: boolean;
  outcome?: string;
}
