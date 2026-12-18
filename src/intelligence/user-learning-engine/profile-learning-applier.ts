/**
 * Profile Learning Applier
 *
 * Applies accumulated session learning data (key moments, emotional patterns,
 * preferences, follow-ups, topics, concerns, stories, and family members)
 * onto a cloned `UserProfile`.
 *
 * @module intelligence/user-learning-engine/profile-learning-applier
 */

import { addFamilyMembers } from './family-members.js';
import type { UserProfile } from '../../types/user-profile.js';
import type { ConversationLearningData } from './types.js';

function applyPreferenceUpdates(updated: UserProfile, learning: ConversationLearningData): void {
  const { responseLength, humorReceptivity } = learning.preferenceUpdates;
  if (responseLength && responseLength !== 'unknown') {
    updated.preferences = {
      ...updated.preferences,
      verbosity:
        responseLength === 'brief'
          ? 'concise'
          : responseLength === 'thorough'
            ? 'storytelling'
            : 'balanced',
    };
  }
  if (humorReceptivity && humorReceptivity !== 'unknown') {
    updated.humorAppreciation = humorReceptivity;
  }
}

function applyInsightsToProfile(updated: UserProfile, learning: ConversationLearningData): void {
  for (const insight of learning.insights) {
    if (insight.type === 'topic_interest' && typeof insight.value === 'string') {
      if (!updated.preferredTopics.includes(insight.value)) {
        updated.preferredTopics.push(insight.value);
      }
    }
    if (insight.type === 'concern' && typeof insight.value === 'string') {
      updated.financialAnxietyTriggers ??= [];
      const concernWords = insight.value
        .toLowerCase()
        .match(/\b(market|crash|retire|debt|job|money|savings|invest|fees|loss)\b/);
      if (concernWords && !updated.financialAnxietyTriggers.includes(concernWords[1])) {
        updated.financialAnxietyTriggers.push(concernWords[1]);
      }
    }
  }
}

function applySharedStories(updated: UserProfile, learning: ConversationLearningData): void {
  if (learning.storiesTold.length === 0) return;
  updated.sharedStories ??= [];
  for (const story of learning.storiesTold) {
    if (!updated.sharedStories.some((s) => s.storyId === story.storyId)) {
      updated.sharedStories.push({
        storyId: story.storyId,
        theme: story.theme,
        sharedAt: story.sharedAt,
        context: story.theme,
      });
    }
  }
  updated.sharedStories = updated.sharedStories.slice(-50);
}

/** Mutate a freshly cloned profile with session learning fields (excluding summary). */
export function applySessionLearningFields(
  updated: UserProfile,
  learning: ConversationLearningData
): void {
  updated.keyMoments = [...(updated.keyMoments ?? []), ...learning.keyMoments];
  updated.emotionalPatterns = [
    ...(updated.emotionalPatterns ?? []),
    ...learning.emotionalPatterns,
  ].slice(-50);

  applyPreferenceUpdates(updated, learning);

  for (const followUp of learning.followUps) {
    if (!updated.pendingFollowUps.some((f) => f.topic === followUp.topic)) {
      updated.pendingFollowUps.push({
        topic: followUp.topic,
        targetDate: followUp.suggestedDate,
        reason: followUp.reason,
      });
    }
  }

  applyInsightsToProfile(updated, learning);
  applySharedStories(updated, learning);

  if (learning.smallDetails.length > 0) {
    updated.familyMembers = [...(updated.familyMembers ?? [])];
    addFamilyMembers(updated.familyMembers, learning.smallDetails);
  }
}
