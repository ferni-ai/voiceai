/**
 * Semantic Message Intent Classification, Time Context & Relationship Inference
 *
 * @module services/outreach/semantic-message/intent-classifier
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { RelationshipStage } from '../persona-voice-generator.js';
import type { MessageIntent, TimeContext } from './types.js';

const log = getLogger().child({ service: 'semantic-message-system' });

interface IntentPattern {
  intent: MessageIntent;
  patterns: RegExp[];
  keywords: string[];
  priority: number;
}

const INTENT_PATTERNS: IntentPattern[] = [
  {
    intent: 'birthday_wish',
    patterns: [/happy\s*birthday/i, /birthday\s*(wish|greeting)/i],
    keywords: ['birthday', 'bday'],
    priority: 100,
  },
  {
    intent: 'sympathy',
    patterns: [/sorry\s*(for|about)\s*(your|the|their)\s*(loss|passing)/i, /condolences/i],
    keywords: ['condolences', 'sorry for your loss', 'sympathy'],
    priority: 100,
  },
  {
    intent: 'congratulations',
    patterns: [/congratulat/i, /congrats/i, /proud\s*of\s*(you|them|her|him)/i],
    keywords: ['congratulations', 'congrats', 'proud of'],
    priority: 90,
  },
  {
    intent: 'morning_greeting',
    patterns: [/good\s*morning/i, /^(say|wish)\s*(her|him|them)?\s*(a\s*)?(good\s*)?morning/i],
    keywords: ['morning', 'wake up'],
    priority: 80,
  },
  {
    intent: 'evening_greeting',
    patterns: [
      /good\s*night/i,
      /^(say|wish)\s*(her|him|them)?\s*(a\s*)?(good\s*)?night/i,
      /sleep\s*well/i,
    ],
    keywords: ['goodnight', 'night', 'sleep'],
    priority: 80,
  },
  {
    intent: 'express_love',
    patterns: [
      /^(say|tell)\s*(that\s*)?(i\s*)?love\s*(you|her|him|them)/i,
      /i\s*love\s*(you|her|him|them)/i,
    ],
    keywords: ['love you', 'love her', 'love him'],
    priority: 75,
  },
  {
    intent: 'express_missing',
    patterns: [
      /^(say|tell)\s*(that\s*)?(i\s*)?miss\s*(you|her|him|them)/i,
      /miss\s*(you|her|him|them)/i,
    ],
    keywords: ['miss you', 'miss her', 'missing'],
    priority: 75,
  },
  {
    intent: 'thinking_of_you',
    patterns: [
      /thinking\s*(of|about)\s*(you|her|him|them)/i,
      /on\s*my\s*mind/i,
      /thought\s*of\s*(you|her|him)/i,
    ],
    keywords: ['thinking of', 'on my mind'],
    priority: 70,
  },
  {
    intent: 'check_in',
    patterns: [
      /check\s*(in|on)/i,
      /see\s*how\s*(you|she|he|they)'?(re|s)?\s*(doing)?/i,
      /how\s*(are|is)\s*(you|she|he)/i,
    ],
    keywords: ['check in', 'how are you', 'see how'],
    priority: 65,
  },
  {
    intent: 'encouragement',
    patterns: [
      /(you|she|he)\s*(got|can\s*do)\s*this/i,
      /believe\s*in\s*(you|her|him)/i,
      /rooting\s*for/i,
    ],
    keywords: ['got this', 'believe in', 'you can do it', 'rooting for'],
    priority: 60,
  },
  {
    intent: 'gratitude',
    patterns: [/thank\s*(you|her|him|them)/i, /grateful/i, /appreciate/i],
    keywords: ['thank', 'grateful', 'appreciate'],
    priority: 60,
  },
  {
    intent: 'apology',
    patterns: [/^(say\s*)?(i'?m\s*)?sorry/i, /apologize/i],
    keywords: ['sorry', 'apologize', 'apology'],
    priority: 60,
  },
  {
    intent: 'good_news',
    patterns: [
      /tell\s*(her|him|them)\s*about/i,
      /share\s*(the\s*)?(news|good\s*news)/i,
      /got\s*(the|a)\s*(job|promotion|offer)/i,
    ],
    keywords: ['good news', 'exciting news', 'tell about'],
    priority: 55,
  },
  {
    intent: 'general_greeting',
    patterns: [/^(say|tell)\s*(her|him|them)?\s*(hi|hello|hey)/i, /^(hi|hello|hey)$/i],
    keywords: ['hi', 'hello', 'hey'],
    priority: 40,
  },
  {
    intent: 'just_because',
    patterns: [/just\s*(wanted\s*to\s*)?(call|reach\s*out|say)/i, /no\s*reason/i],
    keywords: ['just because', 'no reason', 'just wanted'],
    priority: 20,
  },
];

const SPECIAL_DAYS: Record<string, string> = {
  '12-25': 'Christmas',
  '12-24': 'Christmas Eve',
  '1-1': "New Year's Day",
  '2-14': "Valentine's Day",
  '7-4': 'Independence Day',
};

const DEEP_RELATIONSHIPS = [
  'mother',
  'mom',
  'mama',
  'father',
  'dad',
  'papa',
  'spouse',
  'wife',
  'husband',
  'partner',
  'child',
  'son',
  'daughter',
];

const ESTABLISHED_RELATIONSHIPS = [
  'brother',
  'sister',
  'sibling',
  'grandma',
  'grandpa',
  'grandmother',
  'grandfather',
  'grandparent',
  'best friend',
  'bestie',
];

const BUILDING_RELATIONSHIPS = [
  'friend',
  'cousin',
  'aunt',
  'uncle',
  'niece',
  'nephew',
  'colleague',
  'coworker',
];

export function classifyIntent(request: string): MessageIntent {
  const normalized = request.toLowerCase().trim();
  const sortedPatterns = [...INTENT_PATTERNS].sort((a, b) => b.priority - a.priority);

  for (const { intent, patterns, keywords } of sortedPatterns) {
    if (patterns.some((pattern) => pattern.test(normalized))) {
      log.debug({ request, intent, matchType: 'pattern' }, 'Intent classified');
      return intent;
    }
    if (keywords.some((keyword) => normalized.includes(keyword.toLowerCase()))) {
      log.debug({ request, intent, matchType: 'keyword' }, 'Intent classified');
      return intent;
    }
  }

  log.debug({ request, intent: 'custom' }, 'No pattern match, using custom intent');
  return 'custom';
}

function resolveTimeOfDay(hour: number): TimeContext['timeOfDay'] {
  if (hour >= 5 && hour < 9) return 'early_morning';
  if (hour >= 9 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  if (hour >= 21 && hour < 24) return 'night';
  return 'late_night';
}

function resolveSeason(month: number): TimeContext['season'] {
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'fall';
  return 'winter';
}

export function getTimeContext(): TimeContext {
  const now = new Date();
  const month = now.getMonth();
  const dayMonth = `${month + 1}-${now.getDate()}`;

  return {
    timeOfDay: resolveTimeOfDay(now.getHours()),
    dayOfWeek: now.toLocaleDateString('en-US', { weekday: 'long' }),
    isWeekend: now.getDay() === 0 || now.getDay() === 6,
    season: resolveSeason(month),
    isHolidaySeason: month === 10 || month === 11 || (month === 0 && now.getDate() <= 7),
    specialDay: SPECIAL_DAYS[dayMonth],
  };
}

export function inferRelationshipStage(relationship: string): RelationshipStage {
  const lower = relationship.toLowerCase();
  if (DEEP_RELATIONSHIPS.some((r) => lower.includes(r))) return 'deep';
  if (ESTABLISHED_RELATIONSHIPS.some((r) => lower.includes(r))) return 'established';
  if (BUILDING_RELATIONSHIPS.some((r) => lower.includes(r))) return 'building';
  return 'new';
}
