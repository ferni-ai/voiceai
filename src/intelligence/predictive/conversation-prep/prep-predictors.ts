/**
 * Conversation Preparation Predictors
 *
 * Pure prediction functions for likely topics, emotional state, conversation
 * needs, and overall preparation confidence derived from a user's preparation profile.
 *
 * @module intelligence/predictive/conversation-prep/prep-predictors
 */

import type {
  ConversationNeed,
  ConversationPreparation,
  PredictedTopic,
  UserPreparationProfile,
} from '../conversation-preparation.js';

export const PREP_CONFIG = {
  MAX_PREDICTED_TOPICS: 5,
  MAX_TOPIC_HISTORY: 200,
  MAX_OUTCOMES: 100,
  MIN_RECURRING_OCCURRENCES: 3,
  RECENCY_WINDOW_DAYS: 14,
} as const;

function getDayName(day: number): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[day];
}

export function predictTopics(
  profile: UserPreparationProfile,
  targetTime: Date,
  context: {
    knownTopic?: string;
    previousConversationEnd?: string;
    externalEvents?: string[];
  }
): PredictedTopic[] {
  const predictions: PredictedTopic[] = [];
  const now = Date.now();
  const dayOfWeek = targetTime.getDay();

  if (context.knownTopic) {
    predictions.push({
      topic: context.knownTopic,
      category: 'emotions',
      probability: 0.95,
      emotionalIntensity: 0.6,
      reasoning: ['User indicated this topic'],
      preparationNeeded: [],
      likelyToMinimize: false,
      unresolvedAspects: [],
    });
  }

  const recentUnresolved = profile.topicHistory
    .filter((t) => !t.resolved && t.followUpNeeded)
    .filter((t) => now - t.timestamp < PREP_CONFIG.RECENCY_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  for (const unresolved of recentUnresolved) {
    const daysSince = (now - unresolved.timestamp) / (1000 * 60 * 60 * 24);
    const probability = Math.min(0.9, 0.4 + (daysSince / PREP_CONFIG.RECENCY_WINDOW_DAYS) * 0.4);

    predictions.push({
      topic: unresolved.topic,
      category: unresolved.category,
      probability,
      emotionalIntensity: unresolved.emotionalIntensity,
      reasoning: [
        `Unresolved from ${Math.round(daysSince)} days ago`,
        unresolved.followUpNeeded ? 'Follow-up was needed' : '',
      ].filter(Boolean),
      preparationNeeded: ['Review previous discussion'],
      likelyToMinimize: false,
      lastDiscussed: new Date(unresolved.timestamp),
      unresolvedAspects: unresolved.unresolvedAspects,
    });
  }

  for (const [topic, pattern] of profile.recurringTopics) {
    if (pattern.frequency < 2) continue;

    const lastOccurrence = profile.topicHistory
      .filter((t) => t.topic === topic)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!lastOccurrence) continue;

    const daysSinceLast = (now - lastOccurrence.timestamp) / (1000 * 60 * 60 * 24);
    const expectedInterval = 30 / pattern.frequency;
    const overdueRatio = daysSinceLast / expectedInterval;

    if (overdueRatio > 0.7) {
      predictions.push({
        topic,
        category: lastOccurrence.category,
        probability: Math.min(0.8, 0.3 + overdueRatio * 0.3),
        emotionalIntensity: pattern.avgIntensity,
        reasoning: [
          `Recurring topic (${pattern.frequency.toFixed(1)}x/month)`,
          `${Math.round(daysSinceLast)} days since last discussion`,
        ],
        preparationNeeded: [],
        likelyToMinimize: pattern.resolutionRate < 0.5,
        lastDiscussed: new Date(lastOccurrence.timestamp),
        unresolvedAspects: lastOccurrence.unresolvedAspects,
      });
    }
  }

  const matchingTemporalPatterns = profile.temporalPatterns.filter(
    (p) => p.dayOfWeek === undefined || p.dayOfWeek === dayOfWeek
  );

  for (const pattern of matchingTemporalPatterns) {
    for (const topic of pattern.likelyTopics) {
      if (!predictions.some((p) => p.topic === topic)) {
        predictions.push({
          topic,
          category: 'emotions',
          probability: pattern.confidence * 0.6,
          emotionalIntensity: 0.5,
          reasoning: [`Typical topic for ${getDayName(dayOfWeek)}`],
          preparationNeeded: [],
          likelyToMinimize: false,
          unresolvedAspects: [],
        });
      }
    }
  }

  if (context.previousConversationEnd) {
    const followUps = profile.topicSequences.get(context.previousConversationEnd);
    if (followUps && followUps.length > 0) {
      const topicCounts = new Map<string, number>();
      for (const topic of followUps) {
        topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
      }

      for (const [topic, count] of topicCounts) {
        const probability = count / followUps.length;
        if (probability > 0.2 && !predictions.some((p) => p.topic === topic)) {
          predictions.push({
            topic,
            category: 'emotions',
            probability: probability * 0.7,
            emotionalIntensity: 0.5,
            reasoning: [`Often follows discussion of "${context.previousConversationEnd}"`],
            preparationNeeded: [],
            likelyToMinimize: false,
            unresolvedAspects: [],
          });
        }
      }
    }
  }

  predictions.sort((a, b) => b.probability - a.probability);
  return predictions.slice(0, PREP_CONFIG.MAX_PREDICTED_TOPICS);
}

export function predictEmotionalState(
  profile: UserPreparationProfile,
  _targetTime: Date,
  context: { userMood?: string; externalEvents?: string[] }
): ConversationPreparation['predictedEmotionalState'] {
  if (context.userMood) {
    return {
      primaryEmotion: context.userMood,
      intensity: 0.6,
      stability: 'unknown',
      confidence: 0.7,
    };
  }

  const recentOutcomes = profile.outcomes.slice(-5);
  if (recentOutcomes.length > 0) {
    const stateCounts = new Map<string, number>();
    for (const outcome of recentOutcomes) {
      stateCounts.set(
        outcome.emotionalStateObserved,
        (stateCounts.get(outcome.emotionalStateObserved) || 0) + 1
      );
    }

    let maxCount = 0;
    let primaryEmotion = 'neutral';
    for (const [state, count] of stateCounts) {
      if (count > maxCount) {
        maxCount = count;
        primaryEmotion = state;
      }
    }

    return {
      primaryEmotion,
      intensity: 0.5,
      stability: maxCount >= 3 ? 'stable' : 'unknown',
      confidence: Math.min(0.8, 0.4 + maxCount * 0.1),
    };
  }

  return {
    primaryEmotion: 'neutral',
    intensity: 0.5,
    stability: 'unknown',
    confidence: 0.3,
  };
}

export function predictNeeds(
  profile: UserPreparationProfile,
  targetTime: Date,
  context: { userMood?: string }
): ConversationPreparation['predictedNeeds'] {
  const needs: ConversationPreparation['predictedNeeds'] = [];
  const dayOfWeek = targetTime.getDay();
  const hourOfDay = targetTime.getHours();

  const recentNeeds = profile.needsHistory.slice(-20);
  const needCounts = new Map<ConversationNeed, number>();

  for (const entry of recentNeeds) {
    const weight =
      (entry.dayOfWeek === dayOfWeek ? 1.5 : 1) *
      (Math.abs(entry.hourOfDay - hourOfDay) < 4 ? 1.3 : 1);
    needCounts.set(entry.primaryNeed, (needCounts.get(entry.primaryNeed) || 0) + weight);
  }

  const sortedNeeds = Array.from(needCounts.entries()).sort((a, b) => b[1] - a[1]);
  const totalWeight = sortedNeeds.reduce((sum, [, w]) => sum + w, 0);

  for (const [need, weight] of sortedNeeds.slice(0, 3)) {
    needs.push({
      need,
      probability: weight / totalWeight,
      reasoning: `Based on ${profile.needsHistory.filter((n) => n.primaryNeed === need).length} past conversations`,
    });
  }

  if (needs.length === 0) {
    if (context.userMood === 'anxious' || context.userMood === 'stressed') {
      needs.push({ need: 'reassurance', probability: 0.6, reasoning: 'Typical for anxious mood' });
    } else if (context.userMood === 'happy' || context.userMood === 'excited') {
      needs.push({ need: 'celebration', probability: 0.5, reasoning: 'Typical for positive mood' });
    } else {
      needs.push({ need: 'connection', probability: 0.5, reasoning: 'Default need' });
    }
  }

  return needs;
}

export function calculateOverallConfidence(
  profile: UserPreparationProfile,
  topics: PredictedTopic[]
): number {
  let confidence = 0.3;
  confidence += Math.min(0.2, profile.topicHistory.length * 0.005);
  confidence += Math.min(0.15, profile.outcomes.length * 0.005);

  if (profile.outcomes.length > 5) {
    const recentAccuracy =
      profile.outcomes
        .slice(-5)
        .reduce(
          (sum, o) =>
            sum +
            o.predictedTopicsHit.length /
              Math.max(1, o.predictedTopicsHit.length + o.unexpectedTopics.length),
          0
        ) / 5;
    confidence += recentAccuracy * 0.15;
  }

  if (topics.length > 0 && topics[0].probability > 0.7) {
    confidence += 0.1;
  }

  return Math.min(0.9, confidence);
}
