/**
 * Small detail extraction and contextual callbacks for Conversation Quality.
 *
 * @module intelligence/tracking/conversation-quality/small-details
 */

import { nameAsSaid, placeAfter, properNameAsSaid } from '../../../memory/index.js';
import { findCallerName, nameCaptureStrict } from '../../../utils/caller-name.js';

export interface SmallDetail {
  type:
    'user_name' | 'person_name' | 'pet_name' | 'place' | 'company' | 'date' | 'amount' | 'other';
  value: string;
  context: string;
  extractedAt: Date;
}

const LEGACY_USER_NAME_PATTERNS: readonly RegExp[] = [
  /my name(?:'s| is)\s+([A-Z][a-z]+)/gi,
  /(?:^|\s)I'm\s+([A-Z][a-z]+)(?:\s|,|\.|!|$)/gi,
  /call me\s+([A-Z][a-z]+)/gi,
  /(?:^|\s)(?:I am|name's)\s+([A-Z][a-z]+)(?:\s|,|\.|!|$)/gi,
  /^([A-Z][a-z]+)\s+here(?:\s|,|\.|!|$)/gi,
  /this is\s+([A-Z][a-z]+)(?:\s|,|\.|!|$)/gi,
  /(?:^|\s)it's\s+([A-Z][a-z]+)(?:\s|,|\.|!|$)/gi,
];

const NOT_NAMES = new Set(
  'Good Fine Great Happy Sad Worried Excited Tired Sorry Sure Thanks Hello Hey Hi Well Just Really Going Looking Thinking Wondering Calling Speaking Here Ready Done Back New Young Old Busy Free'.split(
    ' '
  )
);

const PERSONA_NAMES = new Set(
  'Ferni Maya Peter Alex Jordan Nayan Santos Chen Taylor John Patel'.split(' ')
);

const PET_PATTERNS: readonly RegExp[] = [
  /my (?:dog|cat|pet|bird|fish)\s+([A-Z][a-z]+)/gi,
  /(?:dog|cat|pet|bird)\s+named\s+([A-Z][a-z]+)/gi,
  /([A-Z][a-z]+),?\s+my\s+(?:dog|cat|pet)/gi,
];

const FAMILY_PATTERNS: readonly RegExp[] = [
  /my (?:wife|husband|spouse|partner|son|daughter|mother|father|brother|sister|mom|dad|kid|child)\s+([A-Z][a-z]+)/gi,
  /([A-Z][a-z]+),?\s+my\s+(?:wife|husband|son|daughter|mother|father)/gi,
];

const AMOUNT_PATTERNS: readonly RegExp[] = [
  /\$[\d,]+(?:\.\d{2})?(?:\s*(?:million|billion|thousand|k|m|b))?/gi,
  /(\d+(?:\.\d+)?)\s*(?:million|billion|thousand)\s*dollars?/gi,
];

function collectUserNameDetails(text: string, now: Date, details: SmallDetail[]): void {
  const strict = nameCaptureStrict();
  const own = strict ? findCallerName(text) : null;
  if (own) {
    details.push({ type: 'user_name', value: own.name, context: own.phrase, extractedAt: now });
  }
  if (strict) return;

  for (const pattern of LEGACY_USER_NAME_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const name = match[1];
      if (
        name &&
        !NOT_NAMES.has(name) &&
        !PERSONA_NAMES.has(name) &&
        name.length >= 2 &&
        name.length <= 15
      ) {
        details.push({
          type: 'user_name',
          value: name,
          context: match[0].trim(),
          extractedAt: now,
        });
      }
    }
  }
}

function collectNamedGroupDetails(
  text: string,
  patterns: readonly RegExp[],
  type: 'pet_name' | 'person_name',
  now: Date,
  details: SmallDetail[]
): void {
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const name = nameAsSaid(match[1]);
      if (name) {
        details.push({ type, value: name, context: match[0], extractedAt: now });
      }
    }
  }
}

function collectPlaceCompanyAndAmountDetails(
  text: string,
  now: Date,
  details: SmallDetail[]
): void {
  const placeOrCompany: Array<[RegExp, 'place' | 'company']> = [
    [
      placeAfter(String.raw`(?:[Ll]ive|[Ll]iving|[Mm]oved|[Mm]oving|[Ff]rom|[Ii]n)(?:\s+to)?`),
      'place',
    ],
    [/\b[Ww]ork(?:ed|ing)?\s+(?:at|for)\s+([A-Z][a-zA-Z]+)/g, 'company'],
    [/\b[Mm]y (?:company|employer|job at)\s+([A-Z][a-zA-Z]+)/g, 'company'],
  ];

  for (const [pattern, type] of placeOrCompany) {
    for (const match of text.matchAll(pattern)) {
      const value = properNameAsSaid(match[1]);
      if (value) {
        details.push({ type, value, context: match[0], extractedAt: now });
      }
    }
  }

  for (const pattern of AMOUNT_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      details.push({
        type: 'amount',
        value: match[0],
        context: text.slice(Math.max(0, index - 20), index + match[0].length + 20),
        extractedAt: now,
      });
    }
  }
}

/**
 * Extract specific details from user messages.
 */
export function extractSmallDetails(text: string): SmallDetail[] {
  const details: SmallDetail[] = [];
  const now = new Date();

  collectUserNameDetails(text, now, details);
  collectNamedGroupDetails(text, PET_PATTERNS, 'pet_name', now, details);
  collectNamedGroupDetails(text, FAMILY_PATTERNS, 'person_name', now, details);
  collectPlaceCompanyAndAmountDetails(text, now, details);

  return details;
}

/**
 * Get a contextual reference to a remembered detail.
 */
export function getDetailCallback(detail: SmallDetail): string {
  switch (detail.type) {
    case 'pet_name':
      return `How's ${detail.value} doing?`;
    case 'person_name':
      return `Give my best to ${detail.value}.`;
    case 'place':
      return `How are things in ${detail.value}?`;
    case 'company':
      return `How's work at ${detail.value}?`;
    default:
      return '';
  }
}
