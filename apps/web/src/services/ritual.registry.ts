/**
 * Ferni Ritual Registry
 * 
 * Central registry of all defined rituals.
 * 
 * @module @ferni/rituals
 */

import { isNoStreaksOn } from '../config/no-streaks.js';
import type { Ritual } from './ritual.types.js';
import { DURATION } from '../config/animation-constants.js';
// ============================================================================
// CONNECTION RITUALS
// ============================================================================

const FIRST_TIME_RITUAL: Ritual = {
  id: 'first-time-ever',
  nameKey: 'rituals.firstTimeEver',
  descriptionKey: 'rituals.firstTimeEverDesc',
  trigger: 'session_start_first_ever',
  priority: 100,
  interruptible: false,
  tags: ['connection', 'welcome', 'critical'],
  
  sequence: [
    {
      type: 'visual',
      action: 'avatar-entrance',
      duration: 1200,
    },
    {
      type: 'audio',
      sound: 'ferni-startup',
    },
    {
      type: 'haptic',
      pattern: 'warm-welcome',
    },
    {
      type: 'pause',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'speech',
      template: 'first_ever_greeting',
      style: 'warm',
    },
  ],
};

const WELCOME_BACK_RITUAL: Ritual = {
  id: 'welcome-back',
  nameKey: 'rituals.welcomeBack',
  descriptionKey: 'rituals.welcomeBackDesc',
  trigger: 'session_start_after_24h',
  priority: 70,
  interruptible: true,
  cooldown: 0, // Always play on qualifying session start
  tags: ['connection', 'welcome'],
  
  sequence: [
    {
      type: 'visual',
      action: 'avatar-anticipation',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'audio',
      sound: 'connection-success',
    },
    {
      type: 'haptic',
      pattern: 'warm-welcome',
    },
    {
      type: 'pause',
      duration: DURATION.SLOW,
    },
    {
      type: 'speech',
      template: 'welcome_back',
      style: 'warm',
    },
  ],
};

const CONNECTION_HEALING_RITUAL: Ritual = {
  id: 'connection-healing',
  nameKey: 'rituals.connectionHealing',
  descriptionKey: 'rituals.connectionHealingDesc',
  trigger: 'session_start', // Triggered by reconnection logic
  conditions: [
    { type: 'user_preference', key: 'wasDisconnected', value: true },
  ],
  priority: 80,
  interruptible: true,
  tags: ['connection', 'recovery'],
  
  sequence: [
    {
      type: 'visual',
      action: 'avatar-settle',
      duration: DURATION.SLOW,
    },
    {
      type: 'audio',
      sound: 'connection-success',
      volume: -6,
    },
    {
      type: 'speech',
      template: 'connection_healed',
      style: 'warm',
    },
  ],
};

// ============================================================================
// CONVERSATION RITUALS
// ============================================================================

const ACKNOWLEDGMENT_RITUAL: Ritual = {
  id: 'emotional-acknowledgment',
  nameKey: 'rituals.emotionalAcknowledgment',
  descriptionKey: 'rituals.emotionalAcknowledgmentDesc',
  trigger: 'emotional_content_detected',
  conditions: [
    { type: 'emotion', emotion: 'vulnerable' },
  ],
  priority: 60,
  interruptible: false,
  cooldown: 60000, // 1 minute cooldown
  tags: ['conversation', 'emotional'],
  
  sequence: [
    {
      type: 'pause',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'visual',
      action: 'avatar-warm',
      duration: DURATION.SLOW,
    },
    {
      type: 'haptic',
      pattern: 'empathy',
    },
    {
      type: 'speech',
      template: 'acknowledgment',
      style: 'warm',
    },
  ],
};

const DEEP_BREATH_RITUAL: Ritual = {
  id: 'deep-breath',
  nameKey: 'rituals.deepBreath',
  descriptionKey: 'rituals.deepBreathDesc',
  trigger: 'emotional_content_detected',
  conditions: [
    {
      type: 'or',
      conditions: [
        { type: 'emotion', emotion: 'anxious' },
        { type: 'emotion', emotion: 'sad' },
      ],
    },
  ],
  priority: 55,
  interruptible: true,
  cooldown: 120000, // 2 minute cooldown
  tags: ['conversation', 'grounding'],
  
  sequence: [
    {
      type: 'visual',
      action: 'avatar-settle',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'audio',
      sound: 'breath-settle',
      volume: -12,
    },
    {
      type: 'pause',
      duration: DURATION.CELEBRATION,
    },
    {
      type: 'speech',
      template: 'deep_breath_transition',
      style: 'thoughtful',
    },
  ],
};

// ============================================================================
// CELEBRATION RITUALS
// ============================================================================

const SMALL_WIN_RITUAL: Ritual = {
  id: 'small-win',
  nameKey: 'rituals.smallWinCelebration',
  descriptionKey: 'rituals.smallWinCelebrationDesc',
  trigger: 'win_detected',
  conditions: [
    { type: 'win_type', winType: 'followed_through' },
  ],
  priority: 50,
  interruptible: true,
  cooldown: 30000, // 30 second cooldown
  tags: ['celebration', 'win'],
  
  sequence: [
    {
      type: 'speech',
      template: 'win_recognition',
      style: 'excited',
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'sparkle',
          duration: DURATION.CELEBRATION,
        },
        {
          type: 'audio',
          sound: 'celebration-small',
        },
        {
          type: 'haptic',
          pattern: 'sparkle',
        },
      ],
    },
    {
      type: 'pause',
      duration: DURATION.NORMAL,
    },
    {
      type: 'speech',
      template: 'win_acknowledgment',
      style: 'warm',
    },
  ],
};

const BIG_WIN_RITUAL: Ritual = {
  id: 'big-win',
  nameKey: 'rituals.bigWinCelebration',
  descriptionKey: 'rituals.bigWinCelebrationDesc',
  trigger: 'win_detected',
  conditions: [
    {
      type: 'or',
      conditions: [
        { type: 'win_type', winType: 'courage_moment' },
        { type: 'win_type', winType: 'breakthrough' },
        { type: 'win_type', winType: 'hard_conversation' },
      ],
    },
  ],
  priority: 80,
  interruptible: false,
  cooldown: 60000, // 1 minute cooldown
  tags: ['celebration', 'win', 'major'],
  
  sequence: [
    {
      type: 'speech',
      template: 'big_win_intro',
      style: 'excited',
    },
    {
      type: 'pause',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'celebration-burst',
          duration: 1200,
        },
        {
          type: 'audio',
          sound: 'celebration-big',
        },
        {
          type: 'haptic',
          pattern: 'celebration',
          intensity: 0.8,
        },
      ],
    },
    {
      type: 'pause',
      duration: DURATION.SLOW,
    },
    {
      type: 'speech',
      template: 'big_win_acknowledgment',
      style: 'warm',
    },
  ],
};

const COURAGE_RITUAL: Ritual = {
  id: 'courage-moment',
  nameKey: 'rituals.courageCelebration',
  descriptionKey: 'rituals.courageCelebrationDesc',
  trigger: 'win_detected',
  conditions: [
    { type: 'win_type', winType: 'courage_moment' },
  ],
  priority: 75,
  interruptible: false,
  tags: ['celebration', 'courage'],
  
  sequence: [
    {
      type: 'pause',
      duration: DURATION.SLOW,
    },
    {
      type: 'speech',
      template: 'courage_recognition',
      style: 'warm',
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'warm-pulse',
          duration: 900,
        },
        {
          type: 'haptic',
          pattern: 'heartbeat',
        },
      ],
    },
    {
      type: 'speech',
      template: 'courage_pride',
      style: 'warm',
    },
  ],
};

// ============================================================================
// MILESTONE RITUALS
// ============================================================================

const STAGE_UP_RITUAL: Ritual = {
  id: 'stage-up',
  nameKey: 'rituals.relationshipStageUp',
  descriptionKey: 'rituals.relationshipStageUpDesc',
  trigger: 'stage_up',
  priority: 90,
  interruptible: false,
  tags: ['milestone', 'relationship', 'critical'],
  
  sequence: [
    {
      type: 'speech',
      template: 'stage_reflection_intro',
      style: 'thoughtful',
    },
    {
      type: 'pause',
      duration: DURATION.GLACIAL,
    },
    {
      type: 'speech',
      template: 'stage_journey_acknowledgment',
      style: 'warm',
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'stage-up-celebration',
          duration: DURATION.GLACIAL,
        },
        {
          type: 'audio',
          sound: 'milestone-reached',
        },
        {
          type: 'haptic',
          pattern: 'milestone',
        },
      ],
    },
    {
      type: 'pause',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'speech',
      template: 'stage_welcome',
      style: 'warm',
    },
  ],
};

const TEAM_UNLOCK_RITUAL: Ritual = {
  id: 'team-unlock',
  nameKey: 'rituals.teamMemberUnlock',
  descriptionKey: 'rituals.teamMemberUnlockDesc',
  trigger: 'team_unlock',
  priority: 85,
  interruptible: false,
  tags: ['milestone', 'team'],
  
  sequence: [
    {
      type: 'speech',
      template: 'team_intro',
      style: 'excited',
    },
    {
      type: 'pause',
      duration: DURATION.SLOWEST,
    },
    {
      type: 'visual',
      action: 'persona-reveal',
      duration: DURATION.DRAMATIC,
    },
    {
      type: 'audio',
      sound: 'team-unlock',
    },
    {
      type: 'speech',
      template: 'team_welcome',
      style: 'warm',
    },
  ],
};

const CONVERSATION_MILESTONE_RITUAL: Ritual = {
  id: 'conversation-milestone',
  nameKey: 'rituals.conversationMilestone',
  descriptionKey: 'rituals.conversationMilestoneDesc',
  trigger: 'conversation_milestone',
  conditions: [
    {
      type: 'or',
      conditions: [
        { type: 'conversation_count', count: 10, operator: 'eq' },
        { type: 'conversation_count', count: 25, operator: 'eq' },
        { type: 'conversation_count', count: 50, operator: 'eq' },
        { type: 'conversation_count', count: 100, operator: 'eq' },
      ],
    },
  ],
  priority: 60,
  interruptible: true,
  tags: ['milestone'],
  
  sequence: [
    {
      type: 'speech',
      template: 'conversation_milestone',
      style: 'warm',
    },
    {
      type: 'visual',
      action: 'gentle-glow',
      duration: DURATION.CELEBRATION,
    },
  ],
};

const STREAK_RITUAL: Ritual = {
  id: 'streak-achieved',
  nameKey: 'rituals.streakAchievement',
  descriptionKey: 'rituals.streakAchievementDesc',
  trigger: 'streak_achieved',
  priority: 55,
  interruptible: true,
  cooldown: 86400000, // Once per day
  tags: ['milestone', 'streak'],
  sequence: [
    {
      type: 'branch',
      condition: { type: 'streak', length: 7, operator: 'gte' },
      then: [
        {
          type: 'speech',
          template: 'streak_week',
          style: 'excited',
        },
        {
          type: 'visual',
          action: 'streak-celebration',
          duration: DURATION.DRAMATIC,
        },
        {
          type: 'audio',
          sound: 'celebration-small',
        },
      ],
      else: [
        {
          type: 'speech',
          template: 'streak_building',
          style: 'warm',
        },
      ],
    },
  ],
};

const ANNIVERSARY_RITUAL: Ritual = {
  id: 'anniversary',
  nameKey: 'rituals.anniversary',
  descriptionKey: 'rituals.anniversaryDesc',
  trigger: 'anniversary',
  conditions: [
    { type: 'days_since_first', days: 365, operator: 'eq' },
  ],
  priority: 95,
  interruptible: false,
  tags: ['milestone', 'anniversary', 'critical'],
  
  sequence: [
    {
      type: 'speech',
      template: 'anniversary_intro',
      style: 'thoughtful',
    },
    {
      type: 'pause',
      duration: 2000,
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'anniversary-celebration',
          duration: 2000,
        },
        {
          type: 'audio',
          sound: 'celebration-big',
        },
        {
          type: 'haptic',
          pattern: 'milestone',
          intensity: 1,
        },
      ],
    },
    {
      type: 'speech',
      template: 'anniversary_reflection',
      style: 'warm',
    },
  ],
};

// ============================================================================
// GOODBYE RITUALS
// ============================================================================

const SESSION_END_RITUAL: Ritual = {
  id: 'session-end',
  nameKey: 'rituals.sessionEnd',
  descriptionKey: 'rituals.sessionEndDesc',
  trigger: 'session_end',
  priority: 30,
  interruptible: true,
  tags: ['goodbye'],
  
  sequence: [
    {
      type: 'speech',
      template: 'session_end',
      style: 'warm',
    },
    {
      type: 'parallel',
      steps: [
        {
          type: 'visual',
          action: 'avatar-wave',
          duration: DURATION.SLOW * 2,
        },
        {
          type: 'audio',
          sound: 'session-end',
        },
      ],
    },
  ],
};

const CALLBACK_PROMISE_RITUAL: Ritual = {
  id: 'callback-promise',
  nameKey: 'rituals.callbackPromise',
  descriptionKey: 'rituals.callbackPromiseDesc',
  trigger: 'session_end',
  conditions: [
    { type: 'user_preference', key: 'hasPendingTopic', value: true },
  ],
  priority: 35,
  interruptible: true,
  tags: ['goodbye', 'callback'],
  
  sequence: [
    {
      type: 'speech',
      template: 'callback_promise',
      style: 'warm',
    },
    {
      type: 'pause',
      duration: DURATION.SLOW,
    },
    {
      type: 'speech',
      template: 'session_end',
      style: 'warm',
    },
  ],
};

// ============================================================================
// REGISTRY EXPORT
// ============================================================================

/**
 * All registered rituals
 */
export const RITUAL_REGISTRY: Ritual[] = [
  // Connection
  FIRST_TIME_RITUAL,
  WELCOME_BACK_RITUAL,
  CONNECTION_HEALING_RITUAL,
  
  // Conversation
  ACKNOWLEDGMENT_RITUAL,
  DEEP_BREATH_RITUAL,
  
  // Celebration
  SMALL_WIN_RITUAL,
  BIG_WIN_RITUAL,
  COURAGE_RITUAL,
  
  // Milestones
  STAGE_UP_RITUAL,
  TEAM_UNLOCK_RITUAL,
  CONVERSATION_MILESTONE_RITUAL,
  ...(isNoStreaksOn() ? [] : [STREAK_RITUAL]), // no streak ritual under VITE_NO_STREAKS
  ANNIVERSARY_RITUAL,
  
  // Goodbye
  SESSION_END_RITUAL,
  CALLBACK_PROMISE_RITUAL,
];

/**
 * Get rituals by trigger type
 */
export function getRitualsByTrigger(trigger: string): Ritual[] {
  return RITUAL_REGISTRY
    .filter(r => r.trigger === trigger)
    .sort((a, b) => b.priority - a.priority);
}

/**
 * Get ritual by ID
 */
export function getRitualById(id: string): Ritual | undefined {
  return RITUAL_REGISTRY.find(r => r.id === id);
}

/**
 * Get rituals by tag
 */
export function getRitualsByTag(tag: string): Ritual[] {
  return RITUAL_REGISTRY.filter(r => r.tags?.includes(tag));
}

