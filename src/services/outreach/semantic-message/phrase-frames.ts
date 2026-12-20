/**
 * Semantic Message Opening, Transition, Closing, and Personal Touch Phrases
 *
 * @module services/outreach/semantic-message/phrase-frames
 */

import type { RelationshipStage } from '../persona-voice-generator.js';

export const OPENINGS: Record<RelationshipStage, Record<string, string[]>> = {
  deep: {
    default: ['Hey {name}.', "Hey {name}, it's me.", '{name}!', 'Hi {name}.'],
    morning: ['Morning, {name}.', 'Hey {name}, morning.', 'Good morning, {name}.'],
    evening: ['Hey {name}.', 'Hi {name}, just calling before bed.'],
    casual: ['Hey.', "Hey, it's me.", '{name}.'],
  },
  established: {
    default: ['Hey {name}!', 'Hi {name}!', "{name}! It's {sender}."],
    morning: ['Good morning, {name}!', 'Morning, {name}!'],
    evening: ['Hey {name}!', 'Good evening, {name}.'],
  },
  building: {
    default: ["Hey {name}, it's {sender}.", "Hi {name}! It's {sender}."],
    morning: ["Good morning, {name}! It's {sender}."],
    evening: ["Hi {name}, it's {sender}."],
  },
  new: {
    default: ['Hi {name}, this is {sender}.', "Hello {name}, it's {sender}."],
    morning: ['Good morning, {name}. This is {sender}.'],
    evening: ['Good evening, {name}. This is {sender}.'],
  },
};

export const TRANSITIONS: Record<string, string[]> = {
  thinking_of_you: [
    'Just thinking about you.',
    "You've been on my mind.",
    'Was just thinking of you.',
    'You crossed my mind.',
  ],
  check_in: [
    'Just wanted to check in.',
    "Wanted to see how you're doing.",
    'Just calling to check on you.',
  ],
  reaching_out: [
    'Just wanted to reach out.',
    'Wanted to give you a call.',
    "Just had a minute and thought I'd call.",
  ],
  no_reason: ['No real reason for calling.', 'Nothing specific, really.', 'No agenda or anything.'],
};

export const CLOSINGS: Record<RelationshipStage, Record<string, string[]>> = {
  deep: {
    default: [
      'Love you.',
      'Love you. Bye.',
      'I love you. Talk soon.',
      'Love you. Call me back when you can.',
    ],
    voicemail: [
      'Love you. No need to call back.',
      'Anyway, love you. Talk whenever.',
      "That's it. Love you.",
    ],
    casual: ["Okay, that's it. Love you.", 'Anyway. Love you.', 'Bye. Love you.'],
  },
  established: {
    default: ['Talk soon!', "Can't wait to catch up!", "Let me know when you're free!"],
    voicemail: ['No need to call back. Just wanted you to know.', 'Talk whenever! No rush.'],
  },
  building: {
    default: ['Talk soon.', 'Hope to hear from you.', 'Take care!'],
    voicemail: ['Feel free to call me back when you have time.'],
  },
  new: {
    default: ['Take care.', 'Talk soon.', 'Have a great day.'],
    voicemail: ['Feel free to return my call at your convenience.'],
  },
};

export const PERSONAL_TOUCHES: Record<string, string[]> = {
  weekend: ["Hope you're having a relaxing weekend.", 'Enjoy your weekend!'],
  holiday_season: [
    "Hope you're enjoying the holiday season.",
    'This time of year always makes me think of you.',
  ],
  long_time: ["I know it's been a while.", "It's been too long."],
  recent_struggle: [
    'I know things have been hard lately.',
    "I've been thinking about what you're going through.",
  ],
  recent_win: ['Still thinking about your good news!', 'Still so happy for you!'],
};
