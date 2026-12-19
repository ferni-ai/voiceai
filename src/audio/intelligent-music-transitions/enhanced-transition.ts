/**
 * Enhanced music transitions integrating per-user Thompson Sampling, A/B testing,
 * music memory callbacks, and transition analytics.
 */

import { createLogger } from '../../utils/safe-logger.js';
import { ensureMusicLearningLoaded, isMusicLearningLoaded } from '../music-learning-persistence.js';
import {
  generateMusicCallback,
  shouldMentionMusicMemory,
  type MusicCallbackPhrase,
} from '../music-memory-integration.js';
import type { MusicSessionContext } from '../music-session-context.js';
import {
  getTransitionAnalytics,
  recordTransitionWithAnalytics,
} from '../music-transition-analytics.js';
import {
  getUserPreferredTransition,
  selectTransitionWithLearning,
} from '../music-user-learning.js';
import { getIntelligentMusicTransition } from './context-transitions.js';
import { generateTransitionOfType } from './typed-transitions.js';
import type {
  EnhancedTransitionResult,
  TransitionInput,
  TransitionResult,
  TransitionType,
} from './types.js';

const log = createLogger({ module: 'IntelligentMusicTransitions' });

function collectCandidateTypes(
  musicContext: MusicSessionContext | null,
  relationshipStage?: TransitionInput['relationshipStage']
): TransitionType[] {
  const types: TransitionType[] = ['silence', 'presence', 'gentle_return', 'acknowledgment'];
  if (musicContext?.startReason === 'celebration') types.push('celebration_close');
  if (musicContext?.startReason === 'thinking') types.push('topic_callback', 'invitation');
  if (relationshipStage === 'friend' || relationshipStage === 'close_friend') {
    types.push('check_in');
  }

  const djChance =
    musicContext?.startReason === 'user_request'
      ? 0.6
      : musicContext?.startReason === 'background' || musicContext?.wasAmbient === true
        ? 0.4
        : 0.25;
  if (Math.random() < djChance) types.push('dj_vibes');
  return types;
}

function selectLearnedTransition(
  userId: string,
  learningDataReady: boolean,
  input: TransitionInput
): { result: TransitionResult; explorationRate: number; usedUserLearning: boolean } {
  const { musicContext, personaId, relationshipStage, isLateNight } = input;
  const learningCtx = {
    startReason: musicContext?.startReason,
    emotionalTone: musicContext?.emotionalToneBeforeMusic,
    isLateNight,
  };
  const userPreferred = learningDataReady ? getUserPreferredTransition(userId, learningCtx) : null;

  if (learningDataReady && userPreferred !== null && Math.random() < 0.8) {
    log.debug({ userId, preferredType: userPreferred }, '🎯 Using user-learned preference');
    return {
      result: generateTransitionOfType(userPreferred, personaId, musicContext),
      explorationRate: 0.2,
      usedUserLearning: true,
    };
  }

  const availableTypes = collectCandidateTypes(musicContext, relationshipStage);
  const selection = selectTransitionWithLearning(userId, availableTypes, learningCtx);
  return {
    result: generateTransitionOfType(selection.selectedType, personaId, musicContext),
    explorationRate: selection.explorationRate,
    usedUserLearning: selection.explorationRate < 0.5,
  };
}

function maybeApplyMusicMemory(
  userId: string,
  personaId: string,
  musicContext: MusicSessionContext | null,
  result: TransitionResult
): { result: TransitionResult; musicCallback?: MusicCallbackPhrase } {
  if (!shouldMentionMusicMemory(userId)) return { result };
  const callback = generateMusicCallback(userId, personaId, {
    emotionalState: musicContext?.emotionalToneBeforeMusic,
    topic: musicContext?.topicBeforeMusic,
  });
  if (callback === null || callback.confidence <= 0.6) return { result };
  if (result.shouldSpeak && Math.random() < 0.3) {
    return {
      musicCallback: callback,
      result: {
        ...result,
        phrase: callback.phrase,
        reasoning: `Music memory callback: ${result.reasoning}`,
        transitionType: 'persona_specific',
      },
    };
  }
  return { result, musicCallback: callback };
}

/**
 * Get an intelligent music transition enhanced with per-user learning, analytics,
 * music memory callbacks, and A/B test variant assignment.
 */
export function getMusicTransition(input: TransitionInput): EnhancedTransitionResult {
  const { musicContext, personaId, userId, sessionId, enableEnhancements = true } = input;

  if (
    !enableEnhancements ||
    userId === undefined ||
    userId === '' ||
    sessionId === undefined ||
    sessionId === ''
  ) {
    return { ...getIntelligentMusicTransition(input), usedUserLearning: false };
  }

  const learningDataReady = isMusicLearningLoaded(userId);
  if (!learningDataReady) {
    void ensureMusicLearningLoaded(userId).catch(() => undefined);
    log.debug({ userId }, '🎵 Learning data not loaded yet, using base transition');
  }

  const analytics = getTransitionAnalytics();
  const experimentVariant = analytics.getVariantAssignment(userId, 'intelligent_transitions_v1');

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
    return { ...baseResult, eventId, experimentVariant, usedUserLearning: false };
  }

  const learned = selectLearnedTransition(userId, learningDataReady, input);
  const { result, musicCallback } = maybeApplyMusicMemory(
    userId,
    personaId,
    musicContext,
    learned.result
  );

  const eventId = recordTransitionWithAnalytics(
    sessionId,
    userId,
    personaId,
    musicContext,
    result,
    experimentVariant ?? 'intelligent'
  );

  return {
    ...result,
    eventId,
    explorationRate: learned.explorationRate,
    musicCallback,
    experimentVariant: experimentVariant ?? undefined,
    usedUserLearning: learned.usedUserLearning,
  };
}
