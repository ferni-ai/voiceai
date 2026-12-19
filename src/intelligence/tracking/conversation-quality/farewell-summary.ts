/**
 * Farewell summary generation ("What to Remember Next Time") for Conversation Quality.
 *
 * @module intelligence/tracking/conversation-quality/farewell-summary
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { extractFollowUps, type FollowUpItem } from './follow-ups.js';
import { extractSmallDetails, type SmallDetail } from './small-details.js';

export interface FarewellSummary {
  nextTimeGreeting: string;
  keyThingsToRemember: string[];
  openLoops: string[];
  endingMood: 'positive' | 'neutral' | 'concerned' | 'distressed';
  relationshipNotes: string;
  specificDetails: SmallDetail[];
  followUps: FollowUpItem[];
}

function extractTopicFromQuestion(question: string): string | null {
  const cleaned = question.replace(/[?!.]/g, '').trim();
  const words = cleaned.split(' ').slice(0, 6);
  return words.length > 2 ? words.join(' ') : null;
}

function detectEndingMood(lastUserMsg: string): FarewellSummary['endingMood'] {
  if (/\b(thanks|thank you|helpful|great|awesome|appreciate)\b/i.test(lastUserMsg)) {
    return 'positive';
  }
  if (/\b(worried|scared|anxious|stressed|overwhelmed)\b/i.test(lastUserMsg)) {
    return 'concerned';
  }
  if (/\b(terrible|awful|crisis|emergency|desperate)\b/i.test(lastUserMsg)) {
    return 'distressed';
  }
  return 'neutral';
}

function generateNextTimeGreeting(
  userName: string | undefined,
  topics: string[],
  endingMood: FarewellSummary['endingMood'],
  emotionalArc: { start: string; end: string }
): string {
  const name = userName !== undefined && userName !== '' ? `, ${userName}` : '';

  if (endingMood === 'distressed') {
    return `Hey${name}. I've been thinking about you. How are you holding up?`;
  }
  if (endingMood === 'concerned') {
    return `Hi${name}. I wanted to check in. How are things going?`;
  }
  if (topics.includes('retirement')) {
    return `Hey${name}! Good to hear from you. Any updates on the retirement front?`;
  }
  if (topics.includes('investment') || topics.includes('investing')) {
    return `Hello${name}! Nice to see you again. How's the portfolio treating you?`;
  }
  if (emotionalArc.end === 'hopeful' || emotionalArc.end === 'positive') {
    return `Hey${name}! Great to hear from you again. How have things been?`;
  }
  return `Hey${name}! Good to see you. What's new?`;
}

function buildRelationshipNotes(
  turnCount: number,
  topics: string[],
  emotionalArc: { start: string; end: string }
): string {
  const notes: string[] = [];

  if (turnCount > 20) {
    notes.push('Had a long, deep conversation');
  } else if (turnCount > 10) {
    notes.push('Good conversation length');
  } else {
    notes.push('Brief check-in');
  }

  if (topics.some((t) => ['family', 'kids', 'spouse', 'parent'].includes(t.toLowerCase()))) {
    notes.push('Discussed personal/family matters');
  }

  if (emotionalArc.start !== emotionalArc.end) {
    notes.push(`Emotional shift: ${emotionalArc.start} → ${emotionalArc.end}`);
  }

  return notes.join('. ');
}

/**
 * Generate a farewell summary for the next conversation.
 */
export function generateFarewellSummary(
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
  topicsDiscussed: string[],
  userProfile: {
    name?: string;
    goals?: Array<{ type: string; status: string }>;
    familyMembers?: Array<{ name: string; relationship: string }>;
  } | null,
  emotionalArc: { start: string; end: string }
): FarewellSummary {
  const logger = getLogger();
  const userMessages = conversationHistory.filter((m) => m.role === 'user');
  const lastFewMessages = userMessages.slice(-5);

  const keyThingsToRemember: string[] = [];
  const openLoops: string[] = [];
  const specificDetails: SmallDetail[] = [];

  for (const msg of userMessages) {
    if (msg.content.includes('?') && msg.content.length > 30) {
      const topic = extractTopicFromQuestion(msg.content);
      if (topic !== null) {
        keyThingsToRemember.push(`Asked about: ${topic}`);
      }
    }
    specificDetails.push(...extractSmallDetails(msg.content));
  }

  for (const topic of topicsDiscussed) {
    const topicMentions = conversationHistory.filter((m) =>
      m.content.toLowerCase().includes(topic.toLowerCase())
    ).length;
    if (topicMentions === 1 || topicMentions === 2) {
      openLoops.push(`Briefly mentioned: ${topic}`);
    }
  }

  const lastUserMsg = lastFewMessages[lastFewMessages.length - 1]?.content ?? '';
  const endingMood = detectEndingMood(lastUserMsg);
  const nextTimeGreeting = generateNextTimeGreeting(
    userProfile?.name,
    topicsDiscussed,
    endingMood,
    emotionalArc
  );
  const relationshipNotes = buildRelationshipNotes(
    conversationHistory.length,
    topicsDiscussed,
    emotionalArc
  );
  const followUps = extractFollowUps(conversationHistory, topicsDiscussed);

  logger.info(
    {
      keyThingsCount: keyThingsToRemember.length,
      openLoopsCount: openLoops.length,
      specificDetailsCount: specificDetails.length,
      endingMood,
    },
    'Generated farewell summary'
  );

  return {
    nextTimeGreeting,
    keyThingsToRemember,
    openLoops,
    endingMood,
    relationshipNotes,
    specificDetails,
    followUps,
  };
}
