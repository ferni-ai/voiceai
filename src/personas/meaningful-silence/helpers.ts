/**
 * Meaningful Silence Selection Helpers
 *
 * Pure persona-aware selection helpers for thoughtful questions, games,
 * topic callbacks, micro-stories, humor, observations, and thinking out loud.
 *
 * @module personas/meaningful-silence/helpers
 */

import { getDynamicSilenceResponseByPersonaId } from '../dynamic-responses.js';
import { GENTLE_HUMOR, GENTLE_OBSERVATIONS, MICRO_STORIES } from '../meaningful-silence-lines.js';
import {
  THINKING_OUT_LOUD,
  THOUGHTFUL_QUESTIONS,
  TIME_AWARE_RESPONSES,
  TOPIC_SPECIFIC_RESPONSES,
} from '../meaningful-silence-phrases.js';
import type { PersonaConfig, StoryConfig } from '../types.js';
import { getCanonicalPersonaId } from '../voice-registry.js';
import { randomFrom } from './cache.js';
import { GAME_SILENCE_RESPONSES, GAME_SUGGESTIONS, PERSONA_QUESTION_STYLE } from './prompts.js';
import type { SilenceContext } from './types.js';

/** Get a thoughtful question synchronously using persona voice or topic cues. */
export function getThoughtfulQuestionSync(context: SilenceContext, persona: PersonaConfig): string {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const sessionId = context.sessionId || 'default-silence-session';
  const questions = getRelevantQuestions(context.topicsDiscussed);

  const personaQuestions = PERSONA_QUESTION_STYLE[canonicalId];
  if (personaQuestions && Math.random() < 0.6) {
    return randomFrom(personaQuestions);
  }

  if (Math.random() < 0.5) {
    const dynamicQuestion = getDynamicSilenceResponseByPersonaId(
      canonicalId,
      sessionId,
      'question'
    );
    if (dynamicQuestion) {
      return dynamicQuestion;
    }
  }

  return randomFrom(questions);
}

/** Get encouragement during game silence while user is thinking. */
export function getGameSilenceResponse(gameType?: string): string {
  const gameResponses =
    GAME_SILENCE_RESPONSES[gameType || 'default'] || GAME_SILENCE_RESPONSES.default;
  return randomFrom(gameResponses);
}

/** Get a persona-specific game suggestion for silence breaks. */
export function getGameSuggestion(personaId: string): string | null {
  const suggestions = GAME_SUGGESTIONS[personaId] || GAME_SUGGESTIONS.ferni;
  return randomFrom(suggestions);
}

/** Select the most personal topic to call back to (newest-first list). */
export function selectBestTopicForCallback(topics: readonly string[]): string | null {
  const personalTopics = [
    'family',
    'kids',
    'spouse',
    'wife',
    'husband',
    'parent',
    'mom',
    'dad',
    'children',
    'daughter',
    'son',
    'health',
    'career',
    'retirement',
    'dream',
    'goal',
    'fear',
  ];

  for (const topic of topics) {
    const lowerTopic = topic.toLowerCase();
    if (personalTopics.some((p) => lowerTopic.includes(p))) {
      return topic;
    }
  }

  return topics.length > 0 ? topics[0] : null;
}

/** Get relevant questions based on topics discussed. */
export function getRelevantQuestions(topics: string[]): string[] {
  const topicLower = topics.map((t) => t.toLowerCase()).join(' ');

  if (
    topicLower.includes('family') ||
    topicLower.includes('kid') ||
    topicLower.includes('parent')
  ) {
    return THOUGHTFUL_QUESTIONS.family;
  }

  if (topicLower.includes('work') || topicLower.includes('job') || topicLower.includes('career')) {
    return THOUGHTFUL_QUESTIONS.work;
  }

  if (
    topicLower.includes('money') ||
    topicLower.includes('invest') ||
    topicLower.includes('save') ||
    topicLower.includes('budget')
  ) {
    return THOUGHTFUL_QUESTIONS.money;
  }

  return THOUGHTFUL_QUESTIONS.general;
}

/** Get persona-specific gentle observations using canonical ID resolution. */
export function getPersonaObservations(persona: PersonaConfig): string[] {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const observationMap: Record<string, string[]> = {
    'nayan-patel': GENTLE_OBSERVATIONS.nayan,
    'peter-john': GENTLE_OBSERVATIONS.peterLynch,
    ferni: GENTLE_OBSERVATIONS.jackB,
    'alex-chen': GENTLE_OBSERVATIONS.alex,
    'maya-santos': GENTLE_OBSERVATIONS.maya,
    'jordan-taylor': GENTLE_OBSERVATIONS.jordan,
  };
  return observationMap[canonicalId] || GENTLE_OBSERVATIONS.jackB;
}

/** Find a story relevant to the topic being discussed. */
export function findRelevantStoryForSilence(
  stories: StoryConfig[],
  topic: string
): StoryConfig | null {
  const topicLower = topic.toLowerCase();
  for (const story of stories) {
    if (story.triggers.some((t) => topicLower.includes(t.toLowerCase()))) {
      return story;
    }
  }
  return null;
}

/** Get time-aware response based on hour (weekend injection removed). */
export function getTimeAwareResponse(hour: number, _isWeekend: boolean): string | null {
  if (hour >= 22 || hour < 5) return randomFrom(TIME_AWARE_RESPONSES.lateNight);
  if (hour >= 5 && hour < 8) return randomFrom(TIME_AWARE_RESPONSES.earlyMorning);
  if (hour >= 18 && hour < 22) return randomFrom(TIME_AWARE_RESPONSES.evening);
  return null;
}

/** Get topic-specific silence response. */
export function getTopicSpecificResponse(topic: string): string | null {
  const topicLower = topic.toLowerCase();

  for (const [key, responses] of Object.entries(TOPIC_SPECIFIC_RESPONSES)) {
    if (topicLower.includes(key)) {
      return randomFrom(responses);
    }
  }

  if (topicLower.match(/\b(mom|dad|parent|kid|child|son|daughter|wife|husband|spouse)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.family);
  }
  if (topicLower.match(/\b(die|death|died|passed|funeral|grief|mourn)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.loss);
  }
  if (topicLower.match(/\b(invest|stock|portfolio|401k|ira|save|budget)\b/)) {
    return randomFrom(TOPIC_SPECIFIC_RESPONSES.money);
  }

  return null;
}

/** Get a persona-specific micro-story. */
export function getPersonaMicroStory(persona: PersonaConfig): string | null {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const storyMap: Record<string, string[]> = {
    'nayan-patel': MICRO_STORIES.nayan,
    'peter-john': MICRO_STORIES.peterLynch,
    ferni: MICRO_STORIES.jackB,
    'alex-chen': MICRO_STORIES.alex,
    'maya-santos': MICRO_STORIES.maya,
    'jordan-taylor': MICRO_STORIES.jordan,
  };
  const stories = storyMap[canonicalId] || MICRO_STORIES.jackB;
  return randomFrom(stories);
}

/** Get persona-appropriate gentle humor (only for humorous personas). */
export function getPersonaHumor(persona: PersonaConfig): string | null {
  const canonicalId = getCanonicalPersonaId(persona.id);
  const humorMap: Record<string, string[]> = {
    'peter-john': GENTLE_HUMOR.peterLynch,
    ferni: GENTLE_HUMOR.jackB,
    'jordan-taylor': GENTLE_HUMOR.jordan,
  };
  const humor = humorMap[canonicalId];
  return humor ? randomFrom(humor) : null;
}

/** Get a "thinking out loud" moment grounded in what the user shared. */
export function getThinkingOutLoudMoment(
  context: SilenceContext,
  _persona: PersonaConfig
): string | null {
  const { lastUserMessage, memorableMoments, recentEmotionalTone, wasDiscussingTopic } = context;

  if (recentEmotionalTone === 'heavy' || (memorableMoments && memorableMoments.length > 0)) {
    let response = randomFrom(THINKING_OUT_LOUD.afterPersonalShare);
    if (memorableMoments && memorableMoments.length > 0) {
      response = response.replace('{topic}', memorableMoments[memorableMoments.length - 1]);
    } else if (wasDiscussingTopic) {
      response = response.replace('{topic}', wasDiscussingTopic);
    } else {
      response = response.replace(/<break time="[^"]+"\/>About \{topic\}\./, '');
    }
    return response;
  }

  if (lastUserMessage && lastUserMessage.trim().endsWith('?')) {
    return randomFrom(THINKING_OUT_LOUD.afterQuestion);
  }

  return randomFrom(THINKING_OUT_LOUD.general);
}
