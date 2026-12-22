/**
 * Meaningful Silence Response Generator
 *
 * Tiered response generator for short, medium, third, and extended silences.
 *
 * @module personas/meaningful-silence/response-generator
 */

import { getDynamicSilenceResponseByPersonaId } from '../dynamic-responses.js';
import {
  COMFORTABLE_PRESENCE,
  MEMORY_CALLBACK_TEMPLATES,
  STORY_OFFERING_TEMPLATES,
} from '../meaningful-silence-phrases.js';
import type { PersonaConfig } from '../types.js';
import { getCanonicalPersonaId } from '../voice-registry.js';
import { randomFrom } from './cache.js';
import {
  findRelevantStoryForSilence,
  getGameSilenceResponse,
  getPersonaHumor,
  getPersonaMicroStory,
  getPersonaObservations,
  getThinkingOutLoudMoment,
  getThoughtfulQuestionSync,
  getTimeAwareResponse,
  getTopicSpecificResponse,
  selectBestTopicForCallback,
} from './helpers.js';
import { tryMusicOrGameOffer } from './music-offers.js';
import type { SilenceContext, SilenceResponse } from './types.js';

function handleShortSilence(
  canonicalPersonaId: string,
  sessionId: string,
  context: SilenceContext,
  currentHour: number,
  isWeekend: boolean
): SilenceResponse {
  if (context.recentEmotionalTone === 'heavy') {
    return {
      type: 'comfortable_presence',
      text: randomFrom(COMFORTABLE_PRESENCE.afterHeavyTopic),
      invitesReply: false,
    };
  }

  if (context.wasDiscussingTopic) {
    const topicResponse = getTopicSpecificResponse(context.wasDiscussingTopic);
    if (topicResponse) {
      return { type: 'topic_specific', text: topicResponse, invitesReply: false };
    }
  }

  if (Math.random() < 0.3) {
    const timeResponse = getTimeAwareResponse(currentHour, isWeekend);
    if (timeResponse) {
      return { type: 'time_aware', text: timeResponse, invitesReply: false };
    }
  }

  return {
    type: 'comfortable_presence',
    text: getDynamicSilenceResponseByPersonaId(canonicalPersonaId, sessionId, 'presence'),
    invitesReply: false,
  };
}

function handleMediumSilence(persona: PersonaConfig, context: SilenceContext): SilenceResponse {
  if (context.memorableMoments && context.memorableMoments.length > 0) {
    const moment = randomFrom(context.memorableMoments);
    return {
      type: 'memory_callback',
      text: randomFrom(MEMORY_CALLBACK_TEMPLATES).replace('{topic}', moment),
      invitesReply: true,
    };
  }

  if (context.topicsDiscussed.length > 0 && Math.random() < 0.4) {
    const topic = selectBestTopicForCallback(context.topicsDiscussed);
    if (topic) {
      return {
        type: 'memory_callback',
        text: randomFrom(MEMORY_CALLBACK_TEMPLATES).replace('{topic}', topic),
        invitesReply: true,
      };
    }
  }

  if (context.turnCount > 3 && Math.random() < 0.3) {
    const microStory = getPersonaMicroStory(persona);
    if (microStory) {
      return { type: 'micro_story', text: microStory, invitesReply: false };
    }
  }

  return {
    type: 'thoughtful_question',
    text: getThoughtfulQuestionSync(context, persona),
    invitesReply: true,
  };
}

function handleThirdSilence(
  persona: PersonaConfig,
  canonicalPersonaId: string,
  sessionId: string,
  context: SilenceContext,
  silenceResponseCount: number
): SilenceResponse {
  if (context.turnCount > 3 && Math.random() < 0.4) {
    const thinkingMoment = getThinkingOutLoudMoment(context, persona);
    if (thinkingMoment) {
      return { type: 'gentle_observation', text: thinkingMoment, invitesReply: false };
    }
  }

  if (Math.random() < 0.1 && context.recentEmotionalTone !== 'heavy') {
    const humor = getPersonaHumor(persona);
    if (humor) {
      return { type: 'gentle_humor', text: humor, invitesReply: false };
    }
  }

  const musicOrGame = tryMusicOrGameOffer(persona, context);
  if (musicOrGame) return musicOrGame;

  if (silenceResponseCount < 2 && Math.random() < 0.4) {
    const microStory = getPersonaMicroStory(persona);
    if (microStory) {
      return { type: 'micro_story', text: microStory, invitesReply: false };
    }
  }

  const dynamicObservation = getDynamicSilenceResponseByPersonaId(
    canonicalPersonaId,
    sessionId,
    'observation'
  );
  if (dynamicObservation && Math.random() < 0.5) {
    return { type: 'gentle_observation', text: dynamicObservation, invitesReply: false };
  }

  const observations = getPersonaObservations(persona);
  return { type: 'gentle_observation', text: randomFrom(observations), invitesReply: false };
}

function handleExtendedSilence(persona: PersonaConfig, context: SilenceContext): SilenceResponse {
  if (persona.stories && persona.stories.length > 0 && context.wasDiscussingTopic) {
    const relevantStory = findRelevantStoryForSilence(persona.stories, context.wasDiscussingTopic);
    if (relevantStory) {
      return {
        type: 'story_offering',
        text: randomFrom(STORY_OFFERING_TEMPLATES),
        invitesReply: true,
      };
    }
  }

  if (Math.random() < 0.5) {
    const microStory = getPersonaMicroStory(persona);
    if (microStory) {
      return { type: 'micro_story', text: microStory, invitesReply: false };
    }
  }

  if (context.turnCount > 10) {
    return {
      type: 'comfortable_presence',
      text: randomFrom(COMFORTABLE_PRESENCE.late_conversation),
      invitesReply: false,
    };
  }

  return {
    type: 'thoughtful_question',
    text: getThoughtfulQuestionSync(context, persona),
    invitesReply: true,
  };
}

/**
 * Generate a meaningful response to silence instead of a generic "still there?".
 */
export function getMeaningfulSilenceResponse(
  persona: PersonaConfig,
  context: SilenceContext
): SilenceResponse {
  const {
    silenceDurationSeconds,
    currentHour = new Date().getHours(),
    isWeekend = [0, 6].includes(new Date().getDay()),
    silenceResponseCount = 0,
    isGameActive = false,
    activeGameType,
    isMusicPlaying = false,
    sessionId = 'default-silence-session',
  } = context;

  const canonicalPersonaId = getCanonicalPersonaId(persona.id);

  if (isGameActive) {
    if (silenceDurationSeconds < 30) {
      return { type: 'comfortable_presence', text: '', invitesReply: false };
    }
    return {
      type: 'comfortable_presence',
      text: getGameSilenceResponse(activeGameType),
      invitesReply: true,
    };
  }

  if (isMusicPlaying && silenceDurationSeconds < 25) {
    return { type: 'comfortable_presence', text: '', invitesReply: false };
  }

  if (silenceDurationSeconds < 15) {
    return handleShortSilence(canonicalPersonaId, sessionId, context, currentHour, isWeekend);
  }

  if (silenceDurationSeconds < 25) {
    return handleMediumSilence(persona, context);
  }

  if (silenceDurationSeconds < 40) {
    return handleThirdSilence(
      persona,
      canonicalPersonaId,
      sessionId,
      context,
      silenceResponseCount
    );
  }

  return handleExtendedSilence(persona, context);
}
