/**
 * Music transition feedback recording, analytics dashboard aggregation, and logging.
 * @module audio/music-transitions/feedback-and-analytics
 */

import { createLogger } from '../../utils/safe-logger.js';
import { writeHeld } from '../../utils/minor-care.js';
import { getTransitionAnalytics, type EngagementSignals } from '../music-transition-analytics.js';
import { updateUserLearning } from '../music-user-learning.js';
import {
  onMusicMemoryStored,
  onTransitionFeedbackRecorded,
} from '../music-learning-persistence.js';
import type { MusicSessionContext, MusicStartReason } from '../music-session-context.js';
import { storeMusicHelpedMemory } from '../music-memory-integration.js';
import type {
  TransitionInput,
  TransitionResult,
  TransitionType,
} from '../intelligent-music-transitions.js';

const log = createLogger({ module: 'IntelligentMusicTransitions' });

export function recordTransitionFeedbackImpl(
  eventId: string,
  userId: string,
  transitionType: TransitionType,
  feedback: {
    wasPositive: boolean;
    confidence: number;
    timeToUserSpeechMs?: number;
    userResponse?: string;
    continuedSession?: boolean;
  },
  context?: {
    startReason?: MusicStartReason;
    emotionalTone?: 'heavy' | 'light' | 'neutral' | 'crisis';
    isLateNight?: boolean;
    musicContext?: MusicSessionContext;
    sessionId?: string; // MINOR_CARE: a held caller's feedback is never learned or kept
  }
): void {
  if (writeHeld(userId, context?.sessionId)) return; // MINOR_CARE: nothing recorded
  // Update user learning
  updateUserLearning(
    userId,
    transitionType,
    {
      wasPositive: feedback.wasPositive,
      confidence: feedback.confidence,
      signals: feedback.userResponse ? [feedback.userResponse] : [],
    },
    context
      ? {
          startReason: context.startReason,
          emotionalTone: context.emotionalTone,
          isLateNight: context.isLateNight,
        }
      : undefined
  );

  // Record analytics engagement signals
  const analytics = getTransitionAnalytics();
  analytics.recordEngagement({
    eventId,
    timeToUserSpeechMs: feedback.timeToUserSpeechMs,
    emotionalResponse: feedback.wasPositive ? 'positive' : 'neutral',
    continuedTopic: true, // TODO: detect from user response
    sessionContinuedMs: feedback.continuedSession ? 300000 : undefined, // 5 min assumed
  });

  // Store music memory if it helped
  if (feedback.wasPositive && feedback.confidence > 0.6 && context?.musicContext) {
    const memoryStored = storeMusicHelpedMemory(
      userId,
      context.musicContext,
      transitionType,
      { userResponse: feedback.userResponse, continuedSession: feedback.continuedSession },
      context.sessionId
    );

    // Trigger persistence for memory
    if (memoryStored) {
      onMusicMemoryStored(userId);
    }
  }

  // 📊 Trigger persistence for updated profile (Thompson Sampling)
  onTransitionFeedbackRecorded(userId);

  log.debug(
    {
      eventId,
      userId,
      wasPositive: feedback.wasPositive,
      transitionType,
    },
    '📊 Transition feedback recorded'
  );
}

/**
 * Get analytics dashboard data
 */
export function getTransitionAnalyticsDashboardImpl(): {
  globalStats: Record<TransitionType, { count: number; positiveRate: number }>;
  recentDecisions: Array<{ type: TransitionType; reasoning: string; timestamp: number }>;
  abTestResults: Record<string, { count: number; positiveRate: number }> | null;
} {
  const analytics = getTransitionAnalytics();
  const allStats = analytics.getAllStats();

  const globalStats: Record<string, { count: number; positiveRate: number }> = {};
  for (const [type, stats] of allStats.entries()) {
    globalStats[type] = {
      count: stats.count,
      positiveRate: stats.positiveResponseRate,
    };
  }

  const recentEvents = analytics.getRecentEvents(20);
  const recentDecisions = recentEvents.map((e) => ({
    type: e.transitionType,
    reasoning: `${e.startReason} → ${e.transitionType}`,
    timestamp: e.timestamp,
  }));

  const abTestResults = analytics.getTestResults('intelligent_transitions_v1');
  const formattedAbResults: Record<string, { count: number; positiveRate: number }> | null =
    abTestResults
      ? Object.fromEntries(
          Object.entries(abTestResults).map(([variant, stats]) => [
            variant,
            { count: stats.count, positiveRate: stats.positiveResponseRate },
          ])
        )
      : null;

  return {
    globalStats: globalStats as Record<TransitionType, { count: number; positiveRate: number }>,
    recentDecisions,
    abTestResults: formattedAbResults,
  };
}

// ============================================================================
// LOGGING & ANALYTICS
// ============================================================================

/**
 * Log a transition decision for analytics
 */
export function logTransitionDecisionImpl(
  sessionId: string,
  input: TransitionInput,
  result: TransitionResult
): void {
  log.info(
    {
      sessionId,
      personaId: input.personaId,
      startReason: input.musicContext?.startReason,
      emotionalTone: input.musicContext?.emotionalToneBeforeMusic,
      transitionType: result.transitionType,
      shouldSpeak: result.shouldSpeak,
      confidence: result.confidence,
      reasoning: result.reasoning,
    },
    '🎵 Intelligent music transition'
  );
}
