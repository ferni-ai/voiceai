/**
 * Occasion templates, tone style profiles, and email subject helpers for personalized outreach.
 */

import type { OutreachOccasion, OutreachTone } from '../types.js';

export interface OccasionTemplate {
  readonly greetings: readonly string[];
  readonly occasionPhrases: readonly string[];
  readonly closings: readonly string[];
  readonly includePersonalContext: boolean;
  readonly includeRecentTopics: boolean;
  readonly includeQuestions: boolean;
}

export interface ToneStyle {
  readonly useEmoji: boolean;
  readonly exclamationLevel: 'none' | 'light' | 'enthusiastic';
  readonly formality: 'casual' | 'semi-formal' | 'formal';
  readonly lengthPreference: 'brief' | 'moderate' | 'detailed';
}

export const OCCASION_TEMPLATES: Record<OutreachOccasion, OccasionTemplate> = {
  christmas: {
    greetings: ['Merry Christmas', 'Happy Holidays', 'Wishing you a wonderful Christmas'],
    occasionPhrases: ['this holiday season', 'as the year winds down', 'during this festive time'],
    closings: [
      'Hope your holidays are filled with joy',
      'Wishing you warmth and happiness',
      "Here's to a magical holiday season",
    ],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: false,
  },
  new_year: {
    greetings: ['Happy New Year', 'Wishing you an amazing new year', "Here's to a fresh start"],
    occasionPhrases: [
      'as we step into the new year',
      'looking ahead to the new year',
      'as one year ends and another begins',
    ],
    closings: [
      "May this year bring you everything you're hoping for",
      'Excited to see what this year has in store for you',
      'Cheers to new beginnings',
    ],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: true,
  },
  thanksgiving: {
    greetings: ['Happy Thanksgiving', 'Wishing you a wonderful Thanksgiving'],
    occasionPhrases: ['this Thanksgiving', "as we reflect on what we're grateful for"],
    closings: ['Grateful to have you in my life', 'Hope you have a wonderful day with loved ones'],
    includePersonalContext: true,
    includeRecentTopics: false,
    includeQuestions: false,
  },
  birthday: {
    greetings: [
      'Happy Birthday',
      'Wishing you the happiest of birthdays',
      'Hope your birthday is as wonderful as you are',
    ],
    occasionPhrases: ['on your special day', 'as you celebrate another year'],
    closings: [
      'May this year bring you joy and adventure',
      "Can't wait to see what this year brings you",
      'Hope your day is filled with everything you love',
    ],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: false,
  },
  anniversary: {
    greetings: ['Happy Anniversary', 'Congratulations on another wonderful year'],
    occasionPhrases: ['on this special milestone', 'as you celebrate this beautiful journey'],
    closings: ["Here's to many more years of happiness", 'Your love is truly inspiring'],
    includePersonalContext: true,
    includeRecentTopics: false,
    includeQuestions: false,
  },
  memorial: {
    greetings: ['Thinking of you today', 'Holding you in my thoughts'],
    occasionPhrases: ['on this day', 'as you remember'],
    closings: ["I'm here if you need anything", 'Sending you love and strength'],
    includePersonalContext: false,
    includeRecentTopics: false,
    includeQuestions: false,
  },
  check_in: {
    greetings: ['Hey', 'Hi', 'Was just thinking about you'],
    occasionPhrases: ['and wanted to check in', "and thought I'd reach out", "it's been a while"],
    closings: ['Would love to catch up sometime', "Let me know how you're doing", 'Miss you!'],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: true,
  },
  thinking_of_you: {
    greetings: ['Hey', 'Just wanted you to know'],
    occasionPhrases: ['I was thinking about you', 'you crossed my mind today'],
    closings: ["Hope you're doing well", 'Sending good vibes your way'],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: true,
  },
  congratulations: {
    greetings: ['Congratulations', 'So proud of you', 'This is amazing news'],
    occasionPhrases: ['what an achievement', 'you deserve this'],
    closings: ["Can't wait to celebrate with you", 'So happy for you'],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: false,
  },
  sympathy: {
    greetings: [
      "I'm so sorry to hear",
      'My heart goes out to you',
      'Thinking of you during this difficult time',
    ],
    occasionPhrases: ["I can't imagine what you're going through", "please know that I'm here"],
    closings: [
      "I'm here for you, whatever you need",
      'Sending you all my love',
      'Take all the time you need',
    ],
    includePersonalContext: false,
    includeRecentTopics: false,
    includeQuestions: false,
  },
  custom: {
    greetings: ['Hey', 'Hi'],
    occasionPhrases: [''],
    closings: [''],
    includePersonalContext: true,
    includeRecentTopics: true,
    includeQuestions: true,
  },
};

export const TONE_STYLES: Record<OutreachTone, ToneStyle> = {
  casual: {
    useEmoji: true,
    exclamationLevel: 'light',
    formality: 'casual',
    lengthPreference: 'brief',
  },
  warm: {
    useEmoji: true,
    exclamationLevel: 'light',
    formality: 'casual',
    lengthPreference: 'moderate',
  },
  formal: {
    useEmoji: false,
    exclamationLevel: 'none',
    formality: 'formal',
    lengthPreference: 'moderate',
  },
  celebratory: {
    useEmoji: true,
    exclamationLevel: 'enthusiastic',
    formality: 'casual',
    lengthPreference: 'moderate',
  },
  supportive: {
    useEmoji: false,
    exclamationLevel: 'none',
    formality: 'semi-formal',
    lengthPreference: 'moderate',
  },
  reflective: {
    useEmoji: false,
    exclamationLevel: 'none',
    formality: 'semi-formal',
    lengthPreference: 'detailed',
  },
};

export function getSubjectForOccasion(occasion: OutreachOccasion, name: string): string {
  switch (occasion) {
    case 'christmas':
      return 'Merry Christmas! 🎄';
    case 'new_year':
      return 'Happy New Year! 🎉';
    case 'thanksgiving':
      return 'Happy Thanksgiving!';
    case 'birthday':
      return `Happy Birthday, ${name}! 🎂`;
    case 'anniversary':
      return 'Happy Anniversary!';
    case 'check_in':
      return 'Thinking of you';
    case 'thinking_of_you':
      return 'Just wanted to say hi';
    case 'congratulations':
      return 'Congratulations!';
    case 'sympathy':
      return 'Thinking of you';
    default:
      return 'A message for you';
  }
}
