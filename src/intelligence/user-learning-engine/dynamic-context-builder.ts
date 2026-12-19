/**
 * Dynamic User Context Builder
 *
 * Builds prompt-ready dynamic context sections from user profile and current
 * session learning state.
 *
 * @module intelligence/user-learning-engine/dynamic-context-builder
 */

import type { UserProfile, KeyMoment, EmotionalPattern } from '../../types/user-profile.js';
import { inferUserPreferences, getPreferenceGuidance } from '../human-behaviors.js';
import type { SmallDetail } from '../conversation-quality.js';
import type { DynamicUserContext, LearningInsight } from './types.js';

export interface LearningSessionSnapshot {
  sessionInsights: LearningInsight[];
  sessionKeyMoments: KeyMoment[];
  sessionSmallDetails: SmallDetail[];
  sessionEmotions: EmotionalPattern[];
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  topicsDiscussed: string[];
}

function buildCommunicationGuidance(
  profile: UserProfile | null,
  sessionInsights: LearningInsight[]
): string {
  let guidance = '';

  if (profile) {
    if (profile.communicationStyle !== 'mixed') {
      guidance = `User prefers ${profile.communicationStyle} communication.`;
    }
    if (profile.preferences.verbosity !== 'balanced') {
      guidance += ` Keep responses ${profile.preferences.verbosity === 'concise' ? 'short and direct' : 'detailed with stories'}.`;
    }
    if (profile.humorAppreciation === 'high') {
      guidance += ' Feel free to be playful and joke.';
    } else if (profile.humorAppreciation === 'low') {
      guidance += ' Keep it serious, minimal humor.';
    }
  }

  const recentInsights = sessionInsights.filter(
    (i) => i.type === 'preference' || i.type === 'communication_style'
  );
  for (const insight of recentInsights) {
    if (insight.key === 'communicationStyle') {
      guidance = `User ${insight.source === 'inferred' ? 'seems to' : ''} prefer${insight.source === 'inferred' ? '' : 's'} ${insight.value} communication.`;
    }
  }

  return guidance;
}

function formatRelationshipDepth(profile: UserProfile | null): string {
  if (!profile) return 'New conversation';
  if (profile.relationshipStage === 'old_friend') {
    return `Close relationship - ${profile.totalConversations} conversations, ${Math.round(profile.totalMinutesTalked / 60)} hours together`;
  }
  if (profile.relationshipStage === 'trusted_advisor') {
    return `Trusted advisor - ${profile.totalConversations} conversations`;
  }
  if (profile.relationshipStage === 'getting_to_know') {
    return `Getting to know each other - ${profile.totalConversations} conversations so far`;
  }
  return 'New conversation';
}

function buildEmotionalHistory(
  sessionEmotions: EmotionalPattern[],
  profile: UserProfile | null
): string {
  let history = '';
  if (sessionEmotions.length > 0) {
    const emotions = sessionEmotions.map((e) => e.emotion);
    history = `This session: ${[...new Set(emotions)].join(' → ')}`;
  }
  if (profile?.emotionalPatterns && profile.emotionalPatterns.length > 0) {
    const recent = profile.emotionalPatterns.slice(-5).map((p) => p.emotion);
    history += history ? `. Recent history: ${recent.join(', ')}` : `Recent: ${recent.join(', ')}`;
  }
  return history;
}

function collectActiveGoals(profile: UserProfile | null): string[] {
  if (!profile?.goals) return [];
  const activeGoals: string[] = [];
  for (const goal of profile.goals.filter(
    (g) => g.status === 'active' || g.status === 'on_track'
  )) {
    let goalStr = `${goal.type}: ${goal.name}`;
    if (goal.progressPercent !== undefined) {
      goalStr += ` (${goal.progressPercent}% complete)`;
    }
    activeGoals.push(goalStr);
  }
  return activeGoals;
}

function collectKnownConcerns(
  profile: UserProfile | null,
  sessionInsights: LearningInsight[]
): string[] {
  const knownConcerns: string[] = [];
  if (profile?.primaryConcerns) {
    knownConcerns.push(...profile.primaryConcerns.filter((c) => c !== 'none' && c !== 'general'));
  }
  for (const insight of sessionInsights.filter((i) => i.type === 'concern')) {
    if (typeof insight.value === 'string') {
      knownConcerns.push(insight.value.slice(0, 50));
    }
  }
  return knownConcerns;
}

/** Build dynamic context for prompt enrichment from profile and session state. */
export function buildDynamicUserContext(
  profile: UserProfile | null,
  state: LearningSessionSnapshot
): DynamicUserContext {
  const communicationGuidance = buildCommunicationGuidance(profile, state.sessionInsights);

  let preferenceGuidance = '';
  if (state.conversationHistory.length >= 3) {
    const userMessages = state.conversationHistory
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    preferenceGuidance = getPreferenceGuidance(inferUserPreferences(userMessages, profile));
  }

  const relevantKeyMoments = state.sessionKeyMoments.slice(-3).map((km) => km.summary);
  if (profile?.keyMoments) {
    const recentProfileMoments = profile.keyMoments
      .filter((km) => {
        const daysSince = (Date.now() - new Date(km.timestamp).getTime()) / (1000 * 60 * 60 * 24);
        return daysSince < 30;
      })
      .slice(-2)
      .map((km) => km.summary);
    relevantKeyMoments.push(...recentProfileMoments);
  }

  const rememberedDetails = state.sessionSmallDetails
    .slice(-5)
    .map((detail) => `${detail.type}: ${detail.value}`);

  const relevantPastTopics = [...state.topicsDiscussed];
  if (profile?.preferredTopics) {
    relevantPastTopics.push(...profile.preferredTopics.slice(0, 3));
  }

  const relationshipDepth = formatRelationshipDepth(profile);
  const emotionalHistory = buildEmotionalHistory(state.sessionEmotions, profile);
  const activeGoals = collectActiveGoals(profile);
  const knownConcerns = collectKnownConcerns(profile, state.sessionInsights);

  const sections: string[] = [];
  if (communicationGuidance) sections.push(`[COMMUNICATION STYLE]\n${communicationGuidance}`);
  if (preferenceGuidance) sections.push(`[LEARNED PREFERENCES]\n${preferenceGuidance}`);
  if (relevantKeyMoments.length > 0) {
    sections.push(
      `[KEY MOMENTS TO REMEMBER]\n${relevantKeyMoments.map((m) => `• ${m}`).join('\n')}`
    );
  }
  if (rememberedDetails.length > 0) {
    sections.push(`[REMEMBERED DETAILS]\n${rememberedDetails.map((d) => `• ${d}`).join('\n')}`);
  }
  if (activeGoals.length > 0) {
    sections.push(`[USER'S ACTIVE GOALS]\n${activeGoals.map((g) => `• ${g}`).join('\n')}`);
  }
  if (knownConcerns.length > 0) {
    sections.push(
      `[KNOWN CONCERNS - Handle Gently]\n${knownConcerns.map((c) => `• ${c}`).join('\n')}`
    );
  }
  if (emotionalHistory) sections.push(`[EMOTIONAL CONTEXT]\n${emotionalHistory}`);

  return {
    communicationGuidance,
    preferenceGuidance,
    relevantKeyMoments,
    relevantPastTopics: [...new Set(relevantPastTopics)],
    rememberedDetails,
    relationshipDepth,
    emotionalHistory,
    activeGoals,
    knownConcerns,
    formattedForPrompt: sections.join('\n\n'),
  };
}
