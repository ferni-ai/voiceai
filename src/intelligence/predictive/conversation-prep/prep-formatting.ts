/**
 * Conversation Preparation Formatting & Pattern Maintenance
 *
 * Pure helpers for rendering ConversationPreparation into LLM prompt context
 * and updating recurring topic statistics on a user's preparation profile.
 *
 * @module intelligence/predictive/conversation-prep/prep-formatting
 */

import type {
  ConversationPreparation,
  TopicHistoryEntry,
  UserPreparationProfile,
} from '../conversation-preparation.js';

export function updateRecurringPattern(
  profile: UserPreparationProfile,
  topic: string,
  entry: Omit<TopicHistoryEntry, 'timestamp'>
): void {
  let pattern = profile.recurringTopics.get(topic);
  const entryDate = new Date();

  if (!pattern) {
    pattern = {
      topic,
      frequency: 0,
      avgIntensity: entry.emotionalIntensity,
      typicalDayOfWeek: [entryDate.getDay()],
      typicalFollowUp: [],
      resolutionRate: entry.resolved ? 1 : 0,
    };
    profile.recurringTopics.set(topic, pattern);
  }

  const topicOccurrences = profile.topicHistory.filter((t) => t.topic === topic).length;
  const oldestEntry = profile.topicHistory.find((t) => t.topic === topic);
  if (oldestEntry) {
    const daysSinceFirst = (Date.now() - oldestEntry.timestamp) / (1000 * 60 * 60 * 24);
    pattern.frequency = (topicOccurrences / Math.max(1, daysSinceFirst)) * 30;
  }

  pattern.avgIntensity = pattern.avgIntensity * 0.8 + entry.emotionalIntensity * 0.2;
  if (!pattern.typicalDayOfWeek.includes(entryDate.getDay())) {
    pattern.typicalDayOfWeek.push(entryDate.getDay());
  }
  pattern.resolutionRate = pattern.resolutionRate * 0.9 + (entry.resolved ? 0.1 : 0);
}

export function formatConversationPrepContext(prep: ConversationPreparation): string {
  if (prep.predictedTopics.length === 0 && prep.predictedNeeds.length === 0) {
    return '';
  }

  const sections: string[] = [
    "[CONVERSATION PREPARATION - Know What's Coming]",
    "You've prepared. You know what they might need:",
    '',
  ];

  if (prep.predictedTopics.length > 0) {
    sections.push('**Likely Topics:**');
    for (const topic of prep.predictedTopics.slice(0, 3)) {
      sections.push(`• ${topic.topic} (${Math.round(topic.probability * 100)}%)`);
      if (topic.likelyToMinimize) {
        sections.push(`  ⚠️ They may minimize this - it matters more than they'll say`);
      }
      if (topic.unresolvedAspects.length > 0) {
        sections.push(`  → Unresolved: ${topic.unresolvedAspects.slice(0, 2).join(', ')}`);
      }
    }
    sections.push('');
  }

  if (prep.predictedNeeds.length > 0) {
    const topNeed = prep.predictedNeeds[0];
    sections.push(`**Primary Need:** ${topNeed.need} (${Math.round(topNeed.probability * 100)}%)`);
    sections.push(`  → ${topNeed.reasoning}`);
    sections.push('');
  }

  sections.push(`**Expected Emotional State:** ${prep.predictedEmotionalState.primaryEmotion}`);
  sections.push(`  Intensity: ${Math.round(prep.predictedEmotionalState.intensity * 100)}%`);
  sections.push(`  Stability: ${prep.predictedEmotionalState.stability}`);
  sections.push('');

  if (prep.topicsToProactivelyRaise.length > 0) {
    sections.push("**Topics They Won't Raise But Should:**");
    for (const topic of prep.topicsToProactivelyRaise.slice(0, 2)) {
      sections.push(`• ${topic.topic}`);
      sections.push(`  Why: ${topic.why}`);
      sections.push(`  Approach: ${topic.approach}`);
    }
    sections.push('');
  }

  if (prep.warmupTopics.length > 0) {
    sections.push(`**Warmup Path:** ${prep.warmupTopics.slice(0, 3).join(' → ')}`);
    sections.push('');
  }

  sections.push(`**Suggested Opening:** "${prep.suggestedOpening.phrase}"`);
  return sections.join('\n');
}
