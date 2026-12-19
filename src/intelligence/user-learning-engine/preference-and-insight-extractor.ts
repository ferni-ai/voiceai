/**
 * Preference & Explicit Insight Extraction Helpers
 *
 * Infers user communication preferences and extracts explicit goal, concern,
 * and topic-interest insights for `UserLearningEngine`.
 *
 * @module intelligence/user-learning-engine/preference-and-insight-extractor
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { UserProfile } from '../../types/user-profile.js';
import type { IntentResult } from '../intent-classifier.js';
import { inferUserPreferences } from '../human-behaviors.js';
import type { LearningInsight, PreferenceUpdates } from './types.js';

const GOAL_PATTERNS = [
  /i('m| am) (trying|planning|hoping|wanting) to (save|retire|buy|pay off)/i,
  /my goal is to/i,
  /i want to (be able to|have|achieve)/i,
];

const CONCERN_PATTERNS = [
  /i('m| am) (worried|concerned|anxious|scared) (about|that)/i,
  /my (biggest|main|primary) (worry|concern|fear)/i,
];

const INTEREST_INTENTS = [
  'request_info',
  'seeking_education',
  'asking_question',
  'requesting_info',
];

/** Learn preference insights from conversation history patterns. */
export function inferPreferenceInsights(
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
  profile: UserProfile | null
): LearningInsight[] {
  const userMessages = conversationHistory.filter((m) => m.role === 'user').map((m) => m.content);
  if (userMessages.length < 3) return [];

  const preferences = inferUserPreferences(userMessages, profile);
  const insights: LearningInsight[] = [];

  if (preferences.communicationStyle !== 'unknown') {
    insights.push({
      type: 'communication_style',
      key: 'communicationStyle',
      value: preferences.communicationStyle,
      confidence: 0.7,
      source: 'inferred',
      capturedAt: new Date(),
    });
  }

  if (preferences.responseLength !== 'unknown') {
    insights.push({
      type: 'preference',
      key: 'verbosity',
      value:
        preferences.responseLength === 'brief'
          ? 'concise'
          : preferences.responseLength === 'thorough'
            ? 'storytelling'
            : 'balanced',
      confidence: 0.7,
      source: 'inferred',
      capturedAt: new Date(),
    });
  }

  if (preferences.storyAppetite !== 'unknown') {
    insights.push({
      type: 'preference',
      key: 'storyAppetite',
      value: preferences.storyAppetite,
      confidence: 0.6,
      source: 'inferred',
      capturedAt: new Date(),
    });
  }

  if (preferences.humorReceptivity !== 'unknown') {
    insights.push({
      type: 'preference',
      key: 'humorAppreciation',
      value: preferences.humorReceptivity,
      confidence: 0.6,
      source: 'inferred',
      capturedAt: new Date(),
    });
  }

  getLogger().debug({ preferences }, 'Learned user preferences');
  return insights;
}

/** Extract explicit goal, concern, and topic-interest insights from a user message. */
export function extractExplicitTurnInsights(
  message: string,
  intent: IntentResult,
  topicsDiscussed: string[]
): LearningInsight[] {
  const messageLower = message.toLowerCase();
  const insights: LearningInsight[] = [];

  if (GOAL_PATTERNS.some((pattern) => pattern.test(messageLower))) {
    insights.push({
      type: 'goal',
      key: 'mentioned_goal',
      value: message.slice(0, 200),
      confidence: 0.9,
      source: 'explicit',
      capturedAt: new Date(),
      context: intent.primary,
    });
  }

  if (CONCERN_PATTERNS.some((pattern) => pattern.test(messageLower))) {
    insights.push({
      type: 'concern',
      key: 'explicit_concern',
      value: message.slice(0, 200),
      confidence: 0.9,
      source: 'explicit',
      capturedAt: new Date(),
    });
  }

  if (INTEREST_INTENTS.includes(intent.primary)) {
    insights.push({
      type: 'topic_interest',
      key: 'interested_topic',
      value: topicsDiscussed[topicsDiscussed.length - 1] || 'general',
      confidence: 0.6,
      source: 'inferred',
      capturedAt: new Date(),
    });
  }

  return insights;
}

/** Build structured preference updates from high-confidence session insights. */
export function buildPreferenceUpdatesFromInsights(
  sessionInsights: LearningInsight[]
): PreferenceUpdates {
  const updates: PreferenceUpdates = {};

  for (const insight of sessionInsights) {
    if (insight.type === 'preference' && insight.confidence > 0.6) {
      if (insight.key === 'verbosity' && typeof insight.value === 'string') {
        updates.responseLength = insight.value as 'brief' | 'thorough' | 'unknown';
      }
      if (insight.key === 'storyAppetite') {
        updates.storyAppetite = insight.value as 'loves_stories' | 'prefers_facts' | 'unknown';
      }
      if (insight.key === 'humorAppreciation') {
        updates.humorReceptivity = insight.value as 'high' | 'medium' | 'low' | 'unknown';
      }
    }
  }

  return updates;
}
