/**
 * Intelligent Music Transitions — context-aware post-music transitions with
 * per-user Thompson Sampling, music memory callbacks, and engagement analytics.
 *
 * Decomposed into focused modules under `./intelligent-music-transitions/`:
 * - `types.ts`: shared transition types and input/output contracts
 * - `persona-phrases.ts`: persona SSML phrase libraries and topic callbacks
 * - `context-transitions.ts`: start-reason context transition generators
 * - `typed-transitions.ts`: transition-type dispatch table
 * - `enhanced-transition.ts`: per-user learning, A/B testing, and memory callbacks
 */

import { writeHeld } from '../utils/minor-care.js';
import { createLogger } from '../utils/safe-logger.js';
import { onMusicMemoryStored, onTransitionFeedbackRecorded } from './music-learning-persistence.js';
import { storeMusicHelpedMemory } from './music-memory-integration.js';
import type { MusicSessionContext, MusicStartReason } from './music-session-context.js';
import {
  getTransitionAnalytics,
  type EngagementSignals,
  type TransitionEvent,
} from './music-transition-analytics.js';
import { updateUserLearning } from './music-user-learning.js';
import { getIntelligentMusicTransition } from './intelligent-music-transitions/context-transitions.js';
import { getMusicTransition } from './intelligent-music-transitions/enhanced-transition.js';
import type {
  TransitionInput,
  TransitionResult,
  TransitionType,
} from './intelligent-music-transitions/types.js';

export type * from './intelligent-music-transitions/types.js';
export { getIntelligentMusicTransition } from './intelligent-music-transitions/context-transitions.js';
export { getMusicTransition } from './intelligent-music-transitions/enhanced-transition.js';
export type { EngagementSignals, TransitionEvent };

const log = createLogger({ module: 'IntelligentMusicTransitions' });

/**
 * Record how the user responded to a transition (eventId from getMusicTransition), to improve
 * future transitions. The caller's words only shape labels; none are kept.
 */
export function recordTransitionFeedback(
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
    sessionId?: string;
  }
): void {
  if (writeHeld(userId, context?.sessionId)) return;

  updateUserLearning(
    userId,
    transitionType,
    {
      wasPositive: feedback.wasPositive,
      confidence: feedback.confidence,
      signals:
        feedback.userResponse !== undefined && feedback.userResponse !== ''
          ? [feedback.userResponse]
          : [],
    },
    context !== undefined
      ? {
          startReason: context.startReason,
          emotionalTone: context.emotionalTone,
          isLateNight: context.isLateNight,
        }
      : undefined
  );

  const analytics = getTransitionAnalytics();
  analytics.recordEngagement({
    eventId,
    timeToUserSpeechMs: feedback.timeToUserSpeechMs,
    emotionalResponse: feedback.wasPositive ? 'positive' : 'neutral',
    continuedTopic: true,
    sessionContinuedMs: feedback.continuedSession === true ? 300000 : undefined,
  });

  if (feedback.wasPositive && feedback.confidence > 0.6 && context?.musicContext !== undefined) {
    const memoryStored = storeMusicHelpedMemory(
      userId,
      context.musicContext,
      transitionType,
      { userResponse: feedback.userResponse, continuedSession: feedback.continuedSession },
      context.sessionId
    );
    if (memoryStored) {
      onMusicMemoryStored(userId);
    }
  }

  onTransitionFeedbackRecorded(userId);
  log.debug(
    { eventId, userId, wasPositive: feedback.wasPositive, transitionType },
    '📊 Transition feedback recorded'
  );
}

/**
 * Get analytics dashboard data for music transitions.
 */
export function getTransitionAnalyticsDashboard(): {
  globalStats: Record<TransitionType, { count: number; positiveRate: number }>;
  recentDecisions: Array<{ type: TransitionType; reasoning: string; timestamp: number }>;
  abTestResults: Record<string, { count: number; positiveRate: number }> | null;
} {
  const analytics = getTransitionAnalytics();
  const allStats = analytics.getAllStats();

  const globalStats: Record<string, { count: number; positiveRate: number }> = {};
  for (const [type, stats] of allStats.entries()) {
    globalStats[type] = { count: stats.count, positiveRate: stats.positiveResponseRate };
  }

  const recentDecisions = analytics.getRecentEvents(20).map((e) => ({
    type: e.transitionType,
    reasoning: `${e.startReason} → ${e.transitionType}`,
    timestamp: e.timestamp,
  }));

  const abTestResults = analytics.getTestResults('intelligent_transitions_v1');
  const formattedAbResults: Record<string, { count: number; positiveRate: number }> | null =
    abTestResults !== null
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

/**
 * Log a transition decision for analytics.
 */
export function logTransitionDecision(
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

export default {
  getIntelligentMusicTransition,
  getMusicTransition,
  logTransitionDecision,
  recordTransitionFeedback,
  getTransitionAnalyticsDashboard,
};
