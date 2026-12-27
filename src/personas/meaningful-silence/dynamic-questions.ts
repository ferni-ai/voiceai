/**
 * Meaningful Silence Dynamic Questions & Async Content Helpers
 *
 * Coaching-level dynamic question generation and async bundle-backed
 * silence helpers (micro-stories, thoughtful questions, music, time-aware).
 *
 * @module personas/meaningful-silence/dynamic-questions
 */

import {
  generateQuestion,
  type QuestionContext,
} from '../../intelligence/coaching/dynamic-questions.js';
import { getCoachingQuestion } from '../../intelligence/coaching-questions.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  MUSIC_OFFERINGS,
  THOUGHTFUL_QUESTIONS,
  TIME_AWARE_RESPONSES,
} from '../meaningful-silence-phrases.js';
import type { PersonaConfig } from '../types.js';
import { getCanonicalPersonaId } from '../voice-registry.js';
import { getSilenceContent, randomFrom } from './cache.js';
import { getPersonaMicroStory, getRelevantQuestions } from './helpers.js';
import type { SilenceContext } from './types.js';

const log = getLogger();

function silenceContextToQuestionContext(
  context: SilenceContext,
  persona: PersonaConfig,
  sessionId: string
): QuestionContext {
  let relationshipStage: 'new' | 'building' | 'established' | 'deep' = 'new';
  if (context.turnCount > 50) relationshipStage = 'deep';
  else if (context.turnCount > 20) relationshipStage = 'established';
  else if (context.turnCount > 5) relationshipStage = 'building';

  let silenceReason: 'processing' | 'distracted' | 'emotional' | 'thinking' | 'unknown' = 'unknown';
  if (context.recentEmotionalTone === 'heavy') silenceReason = 'emotional';
  else if (context.isGameActive) silenceReason = 'thinking';
  else if (context.silenceDurationSeconds > 30) silenceReason = 'processing';

  return {
    personaId: getCanonicalPersonaId(persona.id),
    userId: sessionId,
    sessionId,
    knownFacts: context.memorableMoments || [],
    recentTopics: context.topicsDiscussed,
    relationshipStage,
    conversationDepth: Math.min(10, context.turnCount / 5),
    emotionalState:
      context.recentEmotionalTone === 'heavy'
        ? { primary: 'processing', intensity: 0.7 }
        : undefined,
    recentEmotionalTone: context.recentEmotionalTone,
    hourOfDay: context.currentHour ?? new Date().getHours(),
    isWeekend: context.isWeekend ?? false,
    lastUserMessage: context.lastUserMessage,
    silenceReason,
    turnCount: context.turnCount,
    boundaries: [],
  };
}

export async function getDynamicThoughtfulQuestion(
  context: SilenceContext,
  persona: PersonaConfig,
  sessionId: string,
  options?: {
    memories?: Array<{ topic: string; daysAgo: number; summary: string }>;
    lastTranscript?: string;
    voiceSignals?: {
      pauseBeforeSpeaking?: boolean;
      voiceDropped?: boolean;
      shortAnswers?: boolean;
      changedSubject?: boolean;
    };
  }
): Promise<{ text: string; intent?: string; coachingType?: string }> {
  try {
    const questionContext = silenceContextToQuestionContext(context, persona, sessionId);
    const coachingQuestion = await getCoachingQuestion(questionContext, {
      memories: options?.memories,
      transcript: options?.lastTranscript || context.lastUserMessage,
      signals: options?.voiceSignals,
    });

    log.info(
      {
        personaId: persona.id,
        method: coachingQuestion.generationMethod,
        intent: coachingQuestion.intent.seekingToUnderstand,
        groundedIn: (coachingQuestion as { groundedIn?: { memory?: string } }).groundedIn?.memory
          ?.length,
      },
      '🧠 COACHING: Generated thoughtful question'
    );

    let coachingType = 'standard';
    if ((coachingQuestion as { groundedIn?: unknown }).groundedIn) {
      coachingType = 'memory_grounded';
    } else if (coachingQuestion.intent.timingReason?.includes('pattern')) {
      coachingType = 'pattern_surfacing';
    } else if (coachingQuestion.intent.timingReason?.includes('signal')) {
      coachingType = 'anticipatory';
    } else if (coachingQuestion.intent.timingReason?.includes('Observed')) {
      coachingType = 'mirror';
    }

    return {
      text: coachingQuestion.ssml,
      intent: coachingQuestion.intent.seekingToUnderstand,
      coachingType,
    };
  } catch (error) {
    log.warn(
      { error: String(error) },
      'Coaching question generation failed, using standard dynamic'
    );

    try {
      const questionContext = silenceContextToQuestionContext(context, persona, sessionId);
      let questionType: 'deepening' | 'checking_in' | 'curious' | 'supportive' | 'silence_break' =
        'silence_break';

      if (context.recentEmotionalTone === 'heavy') {
        questionType = 'supportive';
      } else if (context.topicsDiscussed.length > 0 && context.turnCount > 5) {
        questionType = 'deepening';
      } else if (context.turnCount < 3) {
        questionType = 'curious';
      }

      const generated = await generateQuestion(questionContext, questionType);
      return {
        text: generated.ssml,
        intent: generated.intent.seekingToUnderstand,
        coachingType: 'fallback_dynamic',
      };
    } catch {
      const questions = getRelevantQuestions(context.topicsDiscussed);
      return { text: randomFrom(questions), coachingType: 'fallback_static' };
    }
  }
}

async function getMicroStoryAsync(persona: PersonaConfig): Promise<string | null> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (dynamicContent?.micro_stories && dynamicContent.micro_stories.length > 0) {
    return randomFrom(dynamicContent.micro_stories);
  }

  return getPersonaMicroStory(persona);
}

async function getThoughtfulQuestionAsync(
  persona: PersonaConfig,
  topics: string[]
): Promise<string> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (dynamicContent?.thoughtful_questions?.persona_voice) {
    const questions = dynamicContent.thoughtful_questions.persona_voice;
    if (questions.length > 0 && Math.random() < 0.6) {
      return randomFrom(questions);
    }
  }

  const topicLower = topics.map((t) => t.toLowerCase()).join(' ');

  if (
    topicLower.includes('family') ||
    topicLower.includes('kid') ||
    topicLower.includes('parent')
  ) {
    const familyQuestions =
      dynamicContent?.thoughtful_questions?.family || THOUGHTFUL_QUESTIONS.family;
    return randomFrom(familyQuestions);
  }

  if (topicLower.includes('work') || topicLower.includes('job') || topicLower.includes('career')) {
    const workQuestions = dynamicContent?.thoughtful_questions?.work || THOUGHTFUL_QUESTIONS.work;
    return randomFrom(workQuestions);
  }

  const generalQuestions =
    dynamicContent?.thoughtful_questions?.general || THOUGHTFUL_QUESTIONS.general;
  return randomFrom(generalQuestions);
}

async function getMusicOfferingAsync(persona: PersonaConfig): Promise<string> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (dynamicContent?.music_offerings && dynamicContent.music_offerings.length > 0) {
    return randomFrom(dynamicContent.music_offerings);
  }

  return randomFrom(MUSIC_OFFERINGS);
}

async function getTimeAwareResponseAsync(
  persona: PersonaConfig,
  hour: number,
  _isWeekend: boolean
): Promise<string | null> {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const dynamicContent = await getSilenceContent(canonicalId);

  if (hour >= 22 || hour < 5) {
    const lateNight = dynamicContent?.time_aware?.late_night || TIME_AWARE_RESPONSES.lateNight;
    return randomFrom(lateNight);
  }

  if (hour >= 5 && hour < 8) {
    const earlyMorning =
      dynamicContent?.time_aware?.early_morning || TIME_AWARE_RESPONSES.earlyMorning;
    return randomFrom(earlyMorning);
  }

  if (hour >= 18 && hour < 22) {
    const evening = dynamicContent?.time_aware?.evening || TIME_AWARE_RESPONSES.evening;
    return randomFrom(evening);
  }

  return null;
}

export const silenceQuestionOps = {
  silenceContextToQuestionContext,
  getDynamicThoughtfulQuestion,
  getMicroStoryAsync,
  getThoughtfulQuestionAsync,
  getMusicOfferingAsync,
  getTimeAwareResponseAsync,
};
