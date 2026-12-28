/**
 * Story & Key Moment Detection Helpers
 *
 * Pure pattern detectors for assistant story tracking and user key-moment
 * extraction used by `UserLearningEngine`.
 *
 * @module intelligence/user-learning-engine/story-and-moment-detector
 */

import * as teammate from './teammate-moment.js';
import type { KeyMoment } from '../../types/user-profile.js';
import type { EmotionResult } from '../emotion-detector.js';
import type { IntentResult } from '../intent-classifier.js';
import type { ConversationState } from '../conversation-state.js';

const STORY_PATTERNS: Array<{ pattern: RegExp; id: (m: RegExpMatchArray) => string }> = [
  {
    pattern: /\bi remember\b.*\b(1974|1975|1987|2000|2008|2020)/i,
    id: (m) => `year_story_${m[1]}`,
  },
  {
    pattern: /\bback in\b.*\b(19\d{2}|20\d{2})/i,
    id: (m) => `year_story_${m[1]}`,
  },
  { pattern: /\bwhen i (started|founded|created) vanguard/i, id: () => 'vanguard_founding' },
  { pattern: /\bmy father (taught|told|showed) me/i, id: () => 'father_lesson' },
  { pattern: /\bi met (warren|buffett)/i, id: () => 'buffett_meeting' },
  { pattern: /\b(samuelson|paul samuelson)/i, id: () => 'samuelson_story' },
  { pattern: /\bwellington fund/i, id: () => 'wellington_story' },
  { pattern: /\bprincetonl/i, id: () => 'princeton_story' },
  { pattern: /\bindex fund.*folly/i, id: () => 'bogles_folly' },
  { pattern: /\bthe market (crashed|dropped|fell).*\d{2,4}/i, id: () => 'market_crash_story' },
];

const STORY_THEMES = [
  { pattern: /\b(market|crash|recession|panic)/i, theme: 'market_volatility' },
  { pattern: /\b(index fund|passive|low cost)/i, theme: 'index_investing' },
  { pattern: /\b(patience|long.?term|compound)/i, theme: 'patience' },
  { pattern: /\b(family|father|mother|children)/i, theme: 'family' },
  { pattern: /\b(vanguard|wellington)/i, theme: 'career' },
  { pattern: /\b(mistake|wrong|failed|learned)/i, theme: 'lessons' },
];

const VULNERABILITY_PATTERNS = [
  /i('m| am) (scared|afraid|terrified|worried sick)/i,
  /i('ve| have) never told anyone/i,
  /this is hard (to|for me to) (admit|say|talk about)/i,
  /i feel so (alone|lost|overwhelmed|helpless)/i,
  /my (father|mother|dad|mom|parent) (died|passed|left)/i,
  /i lost (my job|everything|my savings)/i,
];

const BREAKTHROUGH_PATTERNS = [
  /i (finally |just )?(understand|get it|realized|see)/i,
  /that makes (so much |a lot of )?sense/i,
  /i('ve| have) been (doing|thinking about) (this|it) (all )?wrong/i,
  /why didn'?t (i|anyone) (see|tell me) this before/i,
  /this (changes|changed) everything/i,
];

const DECISION_PATTERNS = [
  /i('ve| have) decided to/i,
  /i('m| am) going to/i,
  /from now on,? i('ll| will)/i,
  /i('m| am) (finally |ready to )?(ready|committed) to/i,
  /that'?s it,? i('m| am)/i,
];

const CELEBRATION_PATTERNS = [
  /i (finally |just )?(paid off|hit|reached|achieved)/i,
  /we (finally |just )?(did it|made it|got there)/i,
  /i can'?t believe (i|we) (actually|finally)/i,
  /this is (amazing|incredible|the best)/i,
];

const CONCERN_PATTERNS = [
  /i('m| am) (really |very )?(worried|concerned|anxious) (about|that)/i,
  /what (if|happens if) (the market|i lose|we can'?t)/i,
  /i don'?t (know|think) (if|whether) (i|we) can/i,
  /this (keeps|is keeping) me (up|awake) at night/i,
];

const MOMENT_PREFIXES: Record<KeyMoment['type'], string> = {
  shared_vulnerability: 'Opened up about',
  breakthrough: 'Had a breakthrough:',
  milestone: 'Reached a milestone:',
  concern: 'Expressed concern about',
  celebration: 'Celebrated',
  decision: 'Made a decision to',
};

/** Detect if an assistant message tells a recognizable story (for deduplication). */
export function detectStoryTelling(message: string): string | null {
  const messageLower = message.toLowerCase();

  for (const { pattern, id } of STORY_PATTERNS) {
    const match = messageLower.match(pattern);
    if (match) {
      return id(match);
    }
  }

  const hasStoryIndicator =
    /\b(i remember|back in|years ago|one time|let me tell you|when i was|my (father|mother|wife)|at vanguard)\b/i.test(
      messageLower
    );

  if (hasStoryIndicator && message.length > 200) {
    return `story_${message.substring(0, 50).replace(/\W+/g, '_').toLowerCase()}`;
  }

  return null;
}

/** Extract the primary theme of a told story. */
export function extractStoryTheme(message: string): string {
  for (const { pattern, theme } of STORY_THEMES) {
    if (pattern.test(message)) return theme;
  }
  return 'general';
}

/** Generate a natural summary of a key moment. */
function generateMomentSummary(message: string, type: KeyMoment['type']): string {
  const sentences = message.split(/[.!?]+/).filter((s) => s.trim().length > 10);
  let core = sentences.slice(0, 2).join('. ').trim();
  if (core.length > 150) {
    core = `${core.slice(0, 147)}...`;
  }
  return `${MOMENT_PREFIXES[type]} "${core}"`;
}

function classifyMomentPattern(
  messageLower: string,
  distressLevel: number
): { type: KeyMoment['type']; emotionalWeight: KeyMoment['emotionalWeight'] } | null {
  if (VULNERABILITY_PATTERNS.some((p) => p.test(messageLower))) {
    return { type: 'shared_vulnerability', emotionalWeight: 'heavy' };
  }
  if (BREAKTHROUGH_PATTERNS.some((p) => p.test(messageLower))) {
    return { type: 'breakthrough', emotionalWeight: 'medium' };
  }
  if (DECISION_PATTERNS.some((p) => p.test(messageLower))) {
    return { type: 'decision', emotionalWeight: 'medium' };
  }
  if (CELEBRATION_PATTERNS.some((p) => p.test(messageLower))) {
    return { type: 'celebration', emotionalWeight: 'light' };
  }
  if (CONCERN_PATTERNS.some((p) => p.test(messageLower))) {
    return { type: 'concern', emotionalWeight: distressLevel > 0.6 ? 'heavy' : 'medium' };
  }
  return null;
}

/** Detect if a user turn contains a key moment worth remembering. */
export function detectKeyMoment(
  rawMessage: string,
  analysis: {
    emotion: EmotionResult;
    intent: IntentResult;
    state: ConversationState;
  },
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
  topicsDiscussed: string[]
): KeyMoment | null {
  const message = teammate.ownWords(rawMessage); // not a teammate (teammate-moment.ts)
  const messageLower = message.toLowerCase();

  let matched = classifyMomentPattern(messageLower, analysis.emotion.distressLevel);

  const toTeammate = teammate.saidTo(message, conversationHistory); // not a concern
  if (!matched && !toTeammate && analysis.emotion.distressLevel > 0.7) {
    matched = { type: 'concern', emotionalWeight: 'heavy' };
  }

  if (!matched) return null;

  const { type, emotionalWeight } = matched;
  const summary = generateMomentSummary(message, type);

  return {
    id: `km_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    timestamp: new Date(),
    type,
    summary,
    emotionalWeight,
    topics: [...topicsDiscussed],
    followUpNeeded: type === 'concern' || type === 'shared_vulnerability',
    followUpDate: type === 'concern' ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : undefined,
  };
}
