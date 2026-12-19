/**
 * Goal Exploration Templates
 *
 * Example goals and discovery questions across all nine life categories.
 *
 * @module tools/domains/life-planning/goals/goal-templates
 */

import type { GoalCategory } from './goal-types.js';

export const GOAL_TEMPLATES: Record<GoalCategory, { examples: string[]; questions: string[] }> = {
  career: {
    examples: [
      'Get promoted',
      'Learn new skill',
      'Switch careers',
      'Start side business',
      'Improve work-life balance',
    ],
    questions: [
      'Where do you want to be professionally in 5 years?',
      'What skills would make you more valuable?',
      "What's your ideal workday look like?",
    ],
  },
  financial: {
    examples: [
      'Build emergency fund',
      'Pay off debt',
      'Save for down payment',
      'Increase income',
      'Start investing',
    ],
    questions: [
      'What does financial freedom mean to you?',
      "What's your biggest financial worry?",
      'What would you do with an extra $500/month?',
    ],
  },
  health: {
    examples: [
      'Lose weight',
      'Run a 5K',
      'Sleep better',
      'Eat healthier',
      'Reduce stress',
      'Regular checkups',
    ],
    questions: [
      'How do you want to feel in your body?',
      'What healthy habit would change your life?',
      "What's holding you back from being healthier?",
    ],
  },
  relationships: {
    examples: [
      'Date nights weekly',
      'Call family more',
      'Make new friends',
      'Improve communication',
      'Plan family reunion',
    ],
    questions: [
      'Who do you want to spend more time with?',
      'What relationship needs attention?',
      'How do you want to show up for others?',
    ],
  },
  'personal-growth': {
    examples: [
      'Read 12 books',
      'Learn instrument',
      'Take a course',
      'Start journaling',
      'Practice meditation',
    ],
    questions: [
      'What have you always wanted to learn?',
      'What skill would open new doors?',
      'How do you want to grow as a person?',
    ],
  },
  home: {
    examples: [
      'Declutter house',
      'Renovate kitchen',
      'Start garden',
      'Move to new place',
      'Create home office',
    ],
    questions: [
      'What would make your space feel like home?',
      'What project have you been putting off?',
      'Where do you want to live in 5 years?',
    ],
  },
  travel: {
    examples: [
      'Visit 3 new countries',
      'Road trip across country',
      'Weekend getaways monthly',
      'Visit all national parks',
      'Learn to travel solo',
    ],
    questions: [
      'Where is your dream destination?',
      'What kind of traveler do you want to be?',
      'What experience would create lasting memories?',
    ],
  },
  giving: {
    examples: [
      'Volunteer monthly',
      'Donate to charity',
      'Mentor someone',
      'Organize community event',
      'Start foundation',
    ],
    questions: [
      'What cause matters most to you?',
      'How do you want to make a difference?',
      'What legacy do you want to leave?',
    ],
  },
  fun: {
    examples: [
      'Try 12 new restaurants',
      'Attend concerts',
      'Game night weekly',
      'Take up photography',
      'Join sports league',
    ],
    questions: [
      'What makes you lose track of time?',
      'When do you feel most alive?',
      'What did you love doing as a kid?',
    ],
  },
};
