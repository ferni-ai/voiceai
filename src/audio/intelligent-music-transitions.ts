/**
 * Intelligent Music Transitions
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * When music ends, the right response depends on EVERYTHING:
 * - Why music started (emotional processing vs celebration vs background)
 * - What the conversation was about
 * - The user's emotional state
 * - The relationship depth
 * - Whether they were mid-thought
 * - What's worked for THIS user in the past (per-user learning)
 * - Whether we have music memories to reference
 *
 * This system generates contextually appropriate transitions instead of
 * randomly selecting from static phrases like "Ready to continue?"
 *
 * Philosophy: Sometimes the most human response is SILENCE.
 * A friend who just sat with you through a hard moment doesn't immediately
 * ask "Ready to move on?" — they let you come back when you're ready.
 *
 * ENHANCED FEATURES:
 * - Analytics: Tracks which transitions lead to better engagement
 * - User Learning: Learns what works for each individual user (Thompson Sampling)
 * - Music Memory: Remembers what music helped in what situations
 * - A/B Testing: Compare transition strategies to improve over time
 */

import { createLogger } from '../utils/safe-logger.js';
import { writeHeld } from '../utils/minor-care.js';
import type { MusicSessionContext, MusicStartReason } from './music-session-context.js';

// Import enhanced systems
import {
  generateMusicCallback,
  shouldMentionMusicMemory,
  storeMusicHelpedMemory,
  type MusicCallbackPhrase,
} from './music-memory-integration.js';
import {
  getTransitionAnalytics,
  recordTransitionWithAnalytics,
  type EngagementSignals,
  type TransitionEvent,
} from './music-transition-analytics.js';
import {
  getUserPreferredTransition,
  selectTransitionWithLearning,
  updateUserLearning,
} from './music-user-learning.js';

// Persistence hooks for Firestore backup
import {
  ensureMusicLearningLoaded,
  isMusicLearningLoaded,
  onMusicMemoryStored,
  onTransitionFeedbackRecorded,
} from './music-learning-persistence.js';

import { getPersonaPhrase } from './music-transitions/phrase-tables.js';
import { generateTransitionOfType } from './music-transitions/topic-callbacks.js';
import {
  generateBackgroundTransition,
  generateCelebrationTransition,
  generateEmotionalProcessingTransition,
  generateFallbackTransition,
  generateGameTransition,
  generateThinkingTransition,
  generateUserRequestTransition,
} from './music-transitions/transition-generators.js';

import {
  getTransitionAnalyticsDashboardImpl,
  logTransitionDecisionImpl,
  recordTransitionFeedbackImpl,
} from './music-transitions/feedback-and-analytics.js';

const log = createLogger({ module: 'IntelligentMusicTransitions' });

// ============================================================================
// TYPES
// ============================================================================

export interface TransitionResult {
  /** Whether to speak at all */
  shouldSpeak: boolean;

  /** The phrase to say (if shouldSpeak is true) */
  phrase?: string;

  /** Why we chose this response */
  reasoning: string;

  /** How confident we are this is the right response (0-1) */
  confidence: number;

  /** The type of transition for logging/analytics */
  transitionType: TransitionType;
}

export type TransitionType =
  | 'silence' // Don't speak — let them come back
  | 'presence' // Minimal presence ("I'm here")
  | 'gentle_return' // Soft return to conversation ("So...")
  | 'topic_callback' // Reference what we were discussing
  | 'celebration_close' // Close out a celebratory moment
  | 'acknowledgment' // Simple acknowledgment ("Mm.")
  | 'check_in' // Genuine check-in ("How are you feeling?")
  | 'invitation' // Open invitation to continue
  | 'persona_specific' // Something uniquely persona-flavored
  | 'dj_vibes'; // 🎧 DJ offers more music with personality!

export interface TransitionInput {
  /** The music session context */
  musicContext: MusicSessionContext | null;

  /** Current persona ID */
  personaId: string;

  /** Current relationship stage (from intelligence system) */
  relationshipStage?: 'stranger' | 'acquaintance' | 'friend' | 'close_friend';

  /** Current time context */
  isLateNight?: boolean;
  isEarlyMorning?: boolean;

  /** User ID for per-user learning (optional) */
  userId?: string;

  /** Session ID for analytics (optional) */
  sessionId?: string;

  /** Enable enhanced features (analytics, learning, memory) */
  enableEnhancements?: boolean;
}

/**
 * Enhanced transition result with analytics data
 */
export interface EnhancedTransitionResult extends TransitionResult {
  /** Event ID for tracking engagement (if analytics enabled) */
  eventId?: string;

  /** Exploration rate for this decision (0-1, higher = more exploration) */
  explorationRate?: number;

  /** Music memory callback (if available and relevant) */
  musicCallback?: MusicCallbackPhrase;

  /** A/B test variant this user is in */
  experimentVariant?: string;

  /** Whether this was influenced by user learning */
  usedUserLearning: boolean;
}

// ============================================================================
// CORE LOGIC
// ============================================================================

/**
 * Generate an intelligent music transition based on context
 *
 * This is the main entry point. It analyzes the music session context
 * and determines the most human response.
 *
 * @param input - The transition context
 * @returns Transition result with phrase (if any) and reasoning
 */
export function getIntelligentMusicTransition(input: TransitionInput): TransitionResult {
  const { musicContext, personaId, relationshipStage, isLateNight } = input;

  // No context? Fall back to gentle acknowledgment with high silence probability
  if (!musicContext) {
    return generateFallbackTransition(personaId);
  }

  // Route based on why music started
  switch (musicContext.startReason) {
    case 'emotional_processing':
    case 'comfort':
      return generateEmotionalProcessingTransition(musicContext, personaId, relationshipStage);

    case 'celebration':
      return generateCelebrationTransition(musicContext, personaId);

    case 'thinking':
      return generateThinkingTransition(musicContext, personaId);

    case 'user_request':
      return generateUserRequestTransition(musicContext, personaId, relationshipStage);

    case 'game':
      return generateGameTransition(musicContext, personaId);

    case 'background':
    case 'agent_offer':
    default:
      return generateBackgroundTransition(musicContext, personaId, isLateNight);
  }
}

// ============================================================================
// ENHANCED MUSIC TRANSITION (WITH LEARNING + ANALYTICS + MEMORY)
// ============================================================================

/**
 * Get an intelligent music transition with all enhancements
 *
 * This is the recommended entry point. It:
 * 1. Uses per-user learning to select the best transition type (Thompson Sampling)
 * 2. Records analytics for improving the system
 * 3. Checks for relevant music memories to reference
 * 4. Supports A/B testing for experimentation
 *
 * @param input - The transition context
 * @returns Enhanced transition result with analytics data
 */
export function getMusicTransition(input: TransitionInput): EnhancedTransitionResult {
  const {
    musicContext,
    personaId,
    relationshipStage,
    isLateNight,
    userId,
    sessionId,
    enableEnhancements = true,
  } = input;

  // If enhancements disabled or no user/session, use base system
  if (!enableEnhancements || !userId || !sessionId) {
    const baseResult = getIntelligentMusicTransition(input);
    return {
      ...baseResult,
      usedUserLearning: false,
    };
  }

  // 📊 Check if user's learning data is loaded from Firestore
  // The data should be pre-warmed at session start (setupMusicHandler)
  // If not loaded yet, trigger load and use base behavior for this transition
  const learningDataReady = isMusicLearningLoaded(userId);
  if (!learningDataReady) {
    // Trigger async load for next time (don't block this transition)
    void ensureMusicLearningLoaded(userId).catch(() => {
      // Silently ignore - learning will work without persistence
    });
    log.debug({ userId }, '🎵 Learning data not loaded yet, using base transition');
  }

  // Check A/B test assignment
  const analytics = getTransitionAnalytics();
  const experimentVariant = analytics.getVariantAssignment(userId, 'intelligent_transitions_v1');

  // Control group uses base system (for comparison)
  if (experimentVariant === 'control') {
    const baseResult = getIntelligentMusicTransition(input);
    const eventId = recordTransitionWithAnalytics(
      sessionId,
      userId,
      personaId,
      musicContext,
      baseResult,
      experimentVariant
    );
    return {
      ...baseResult,
      eventId,
      experimentVariant,
      usedUserLearning: false,
    };
  }

  // Check for user preferences first (only if learning data is loaded)
  const userPreferred = learningDataReady
    ? getUserPreferredTransition(userId, {
        startReason: musicContext?.startReason,
        emotionalTone: musicContext?.emotionalToneBeforeMusic,
        isLateNight,
      })
    : null;

  let result: TransitionResult;
  let explorationRate = 0;
  let usedUserLearning = false;

  // If user has a strong preference and data is loaded, honor it (with some exploration)
  if (learningDataReady && userPreferred && Math.random() < 0.8) {
    result = generateTransitionOfType(userPreferred, personaId, musicContext, relationshipStage);
    usedUserLearning = true;
    explorationRate = 0.2;
    log.debug({ userId, preferredType: userPreferred }, '🎯 Using user-learned preference');
  } else {
    // Use Thompson Sampling to balance explore/exploit
    const availableTypes: TransitionType[] = [
      'silence',
      'presence',
      'gentle_return',
      'acknowledgment',
    ];

    // Add context-appropriate types
    if (musicContext?.startReason === 'celebration') {
      availableTypes.push('celebration_close');
    }
    if (musicContext?.startReason === 'thinking') {
      availableTypes.push('topic_callback', 'invitation');
    }
    if (relationshipStage === 'friend' || relationshipStage === 'close_friend') {
      availableTypes.push('check_in');
    }

    // 🎧 DJ VIBES: Make Ferni feel like a personal DJ!
    // This makes the DJ feel alive - not just an auto-queue robot.
    // Higher chance for user-requested music (they wanted tunes!)
    if (musicContext?.startReason === 'user_request') {
      // User asked for music - they're in the mood! 60% DJ vibes
      if (Math.random() < 0.6) {
        availableTypes.push('dj_vibes');
      }
    } else if (musicContext?.startReason === 'background' || musicContext?.wasAmbient) {
      // Ambient/background - 40% chance
      if (Math.random() < 0.4) {
        availableTypes.push('dj_vibes');
      }
    } else if (Math.random() < 0.25) {
      // Other music - 25% chance
      availableTypes.push('dj_vibes');
    }

    const selection = selectTransitionWithLearning(userId, availableTypes, {
      startReason: musicContext?.startReason,
      emotionalTone: musicContext?.emotionalToneBeforeMusic,
      isLateNight,
    });

    result = generateTransitionOfType(
      selection.selectedType,
      personaId,
      musicContext,
      relationshipStage
    );
    explorationRate = selection.explorationRate;
    usedUserLearning = selection.explorationRate < 0.5; // Low exploration = using learned preferences
  }

  // Check for music memory to mention
  let musicCallback: MusicCallbackPhrase | undefined;
  if (shouldMentionMusicMemory(userId)) {
    const callback = generateMusicCallback(userId, personaId, {
      emotionalState: musicContext?.emotionalToneBeforeMusic,
      topic: musicContext?.topicBeforeMusic,
    });
    if (callback && callback.confidence > 0.6) {
      musicCallback = callback;
      // Optionally incorporate into phrase
      if (result.shouldSpeak && Math.random() < 0.3) {
        result = {
          ...result,
          phrase: callback.phrase,
          reasoning: `Music memory callback: ${result.reasoning}`,
          transitionType: 'persona_specific',
        };
      }
    }
  }

  // Record for analytics
  const eventId = recordTransitionWithAnalytics(
    sessionId,
    userId,
    personaId,
    musicContext,
    result,
    experimentVariant || 'intelligent'
  );

  return {
    ...result,
    eventId,
    explorationRate,
    musicCallback,
    experimentVariant: experimentVariant ?? undefined,
    usedUserLearning,
  };
}

export function recordTransitionFeedback(
  ...args: Parameters<typeof recordTransitionFeedbackImpl>
): ReturnType<typeof recordTransitionFeedbackImpl> {
  return recordTransitionFeedbackImpl(...args);
}

export function getTransitionAnalyticsDashboard(): ReturnType<
  typeof getTransitionAnalyticsDashboardImpl
> {
  return getTransitionAnalyticsDashboardImpl();
}

export function logTransitionDecision(
  ...args: Parameters<typeof logTransitionDecisionImpl>
): ReturnType<typeof logTransitionDecisionImpl> {
  return logTransitionDecisionImpl(...args);
}

// ============================================================================
// EXPORTS
// ============================================================================

export {
  type EngagementSignals,
  // Re-export types from other modules for convenience
  type TransitionEvent,
};

export default {
  // Core functions
  getIntelligentMusicTransition,
  getMusicTransition,
  logTransitionDecision,

  // Feedback/learning
  recordTransitionFeedback,

  // Analytics
  getTransitionAnalyticsDashboard,
};
