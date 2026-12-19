/**
 * Pure interaction history statistics and conversation topic suggestion builders.
 *
 * @module services/contacts/contact-relationship/history-analytics
 */

import type {
  ContactRelationship,
  InteractionRecord,
  InteractionStats,
  InteractionType,
  TopicDiscussionSuggestion,
} from './types.js';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_MONTH = MS_PER_DAY * 30;

function determineSentimentTrend(
  history: readonly InteractionRecord[]
): InteractionStats['sentimentTrend'] {
  const recent = history.slice(0, 10);
  const previous = history.slice(10, 20);
  if (previous.length < 5) return 'unknown';

  const recentPositive = recent.filter((i) => i.sentiment === 'positive').length;
  const previousPositive = previous.filter((i) => i.sentiment === 'positive').length;
  if (recentPositive > previousPositive + 2) return 'improving';
  if (recentPositive < previousPositive - 2) return 'declining';
  return 'stable';
}

function chooseSuggestedNextInteraction(byType: Record<string, number>): InteractionType {
  const mostCommon = Object.entries(byType).sort((a, b) => b[1] - a[1])[0];
  const topType = mostCommon?.[0];
  const textCount = byType['text'] ?? 0;
  const callCount = byType['call'] ?? 0;

  if (topType === 'text' && callCount < textCount / 3) {
    return 'call';
  }
  if (topType === 'call' && (byType['hangout'] ?? 0) === 0) {
    return 'hangout';
  }
  return (topType as InteractionType | undefined) ?? 'text';
}

export function computeInteractionStats(
  history: readonly InteractionRecord[],
  nowMs: number = Date.now()
): InteractionStats {
  if (history.length === 0) {
    return {
      totalInteractions: 0,
      byType: {},
      avgPerMonth: 0,
      longestStreak: null,
      lastByType: {},
      sentimentTrend: 'unknown',
      suggestedNextInteraction: 'text',
    };
  }

  const byType: Record<string, number> = {};
  const lastByType: Record<string, Date> = {};
  let longestStreak: { type: InteractionType; count: number } | null = null;

  for (const int of history) {
    byType[int.type] = (byType[int.type] ?? 0) + 1;
    const prevLast = lastByType[int.type];
    if (prevLast === undefined || int.date > prevLast) {
      lastByType[int.type] = int.date;
    }
    if (int.isStreak === true && int.streakCount !== undefined && int.streakCount > 0) {
      if (longestStreak === null || int.streakCount > longestStreak.count) {
        longestStreak = { type: int.type, count: int.streakCount };
      }
    }
  }

  const oldest = history[history.length - 1]?.date ?? new Date(nowMs);
  const monthsSpan = Math.max(1, Math.ceil((nowMs - oldest.getTime()) / MS_PER_MONTH));
  const avgPerMonth = Math.round((history.length / monthsSpan) * 10) / 10;

  return {
    totalInteractions: history.length,
    byType,
    avgPerMonth,
    longestStreak,
    lastByType,
    sentimentTrend: determineSentimentTrend(history),
    suggestedNextInteraction: chooseSuggestedNextInteraction(byType),
  };
}

export function computeTopicsToDiscuss(
  contact: ContactRelationship,
  now: Date = new Date()
): TopicDiscussionSuggestion[] {
  if (contact.topics.length === 0) return [];

  return contact.topics
    .filter((t) => t.mentionCount >= 2)
    .sort((a, b) => b.mentionCount - a.mentionCount)
    .slice(0, 5)
    .map((topic) => {
      const daysSince = Math.floor((now.getTime() - topic.lastMentioned.getTime()) / MS_PER_DAY);
      let suggestion: string;
      if (daysSince > 30) {
        suggestion = `It's been a while since you discussed ${topic.topic}. Ask how it's going!`;
      } else if (topic.sentiment === 'negative') {
        suggestion = `Check in on ${topic.topic} - they seemed stressed about it.`;
      } else if (topic.sentiment === 'positive') {
        suggestion = `They were excited about ${topic.topic} - celebrate their progress!`;
      } else {
        suggestion = `${topic.topic} comes up often. Show you remember!`;
      }

      return {
        topic: topic.topic,
        lastDiscussed: topic.lastMentioned,
        sentiment: topic.sentiment ?? 'neutral',
        suggestion,
      };
    });
}
