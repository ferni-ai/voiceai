/**
 * Proactive Insight Selector
 *
 * Generates natural mid-conversation follow-up prompts based on profile
 * follow-ups, goal milestones, recent key moments, and session details.
 *
 * @module intelligence/user-learning-engine/proactive-insight-selector
 */

import * as teammate from './teammate-moment.js';
import type { UserProfile } from '../../types/user-profile.js';
import type { SmallDetail } from '../conversation-quality.js';

function formatTimeAgoString(timestamp: Date | string): string {
  const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 1) return 'earlier';
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return 'a few days ago';
  if (diffDays < 14) return 'last week';
  if (diffDays < 30) return 'a couple weeks ago';
  return 'last month';
}

function selectPendingFollowUpPrompt(profile: UserProfile | null): string | null {
  if (!profile?.pendingFollowUps || profile.pendingFollowUps.length === 0) return null;
  const followUp = profile.pendingFollowUps[0];
  const daysSince = Math.floor(
    (Date.now() - new Date(followUp.targetDate).getTime()) / (1000 * 60 * 60 * 24)
  );
  if (daysSince >= 0) {
    return `I've been meaning to ask - how's that ${followUp.topic} situation going?`;
  }
  return null;
}

function selectGoalMilestonePrompt(profile: UserProfile | null): string | null {
  if (!profile?.goals || profile.goals.length === 0) return null;
  const activeGoals = profile.goals.filter((g) => g.status === 'active' || g.status === 'on_track');

  for (const goal of activeGoals) {
    const progress = goal.progressPercent;
    if (progress !== undefined && progress >= 90) {
      return `You're so close to that ${goal.type} goal! How does it feel being at ${progress}%?`;
    }
    if (progress !== undefined && progress >= 45 && progress <= 55) {
      return `You're about halfway to your ${goal.type} goal. That's real progress.`;
    }
  }
  return null;
}

function selectRecentKeyMomentPrompt(profile: UserProfile | null): string | null {
  if (!profile?.keyMoments || profile.keyMoments.length === 0) return null;
  const recentMoments = profile.keyMoments.filter((km) => {
    const daysSince = (Date.now() - new Date(km.timestamp).getTime()) / (1000 * 60 * 60 * 24);
    return daysSince < 30 && km.followUpNeeded && !teammate.isTalk(km.summary);
  });

  if (recentMoments.length === 0 || Math.random() >= 0.3) return null;
  const moment = recentMoments[0];
  const timeAgo = formatTimeAgoString(moment.timestamp);
  if (moment.type === 'concern') {
    return `I've been thinking about what you mentioned ${timeAgo}. How are you feeling about that now?`;
  }
  if (moment.type === 'decision') {
    return `How's that decision you made ${timeAgo} working out?`;
  }
  return null;
}

function selectSmallDetailPrompt(sessionSmallDetails: SmallDetail[]): string | null {
  if (sessionSmallDetails.length === 0 || Math.random() >= 0.2) return null;
  const detail = sessionSmallDetails[Math.floor(Math.random() * sessionSmallDetails.length)];
  if (detail.type === 'person_name') return `By the way, how's ${detail.value} doing?`;
  if (detail.type === 'pet_name') return `How's ${detail.value}?`;
  return null;
}

/** Generate a natural proactive insight suggestion for the current turn. */
export function selectProactiveInsight(
  profile: UserProfile | null,
  turnCount: number,
  sessionSmallDetails: SmallDetail[],
  topicsDiscussed: string[],
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>
): string | null {
  if (turnCount < 4) return null;
  if (turnCount > 8 && turnCount % 6 !== 0) return null;

  const candidate =
    selectPendingFollowUpPrompt(profile) ??
    selectGoalMilestonePrompt(profile) ??
    selectRecentKeyMomentPrompt(profile) ??
    selectSmallDetailPrompt(sessionSmallDetails);
  if (candidate !== null) return candidate;

  const shallowTopics = topicsDiscussed.filter((topic) => {
    const mentions = conversationHistory.filter((m) =>
      m.content.toLowerCase().includes(topic.toLowerCase())
    ).length;
    return mentions <= 2;
  });

  if (shallowTopics.length > 0 && Math.random() < 0.25) {
    return `You mentioned ${shallowTopics[0]} earlier. Was there more to that?`;
  }

  return null;
}
