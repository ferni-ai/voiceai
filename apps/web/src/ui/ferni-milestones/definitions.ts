/**
 * Ferni Milestones Definitions & Lookup Tables
 *
 * @module ferni-milestones/definitions
 */

import type { Milestone, MilestoneType } from './types.js';

function defineMilestone(
  id: MilestoneType,
  category: Milestone['category'],
  key: string,
  target?: number
): Milestone {
  const base: Milestone = {
    id,
    category,
    name: `ferniMilestones.${key}.name`,
    message: `ferniMilestones.${key}.message`,
    subtitle: `ferniMilestones.${key}.subtitle`,
    celebrated: false,
  };
  return target !== undefined ? { ...base, progress: 0, target } : base;
}

export const MILESTONES: Milestone[] = [
  // RELATIONSHIP MILESTONES
  defineMilestone('first-hello', 'relationship', 'firstHello'),
  defineMilestone('week-together', 'relationship', 'weekTogether', 7),
  defineMilestone('month-of-growth', 'relationship', 'monthOfGrowth', 30),
  defineMilestone('one-year', 'relationship', 'oneYear', 365),
  defineMilestone('welcome-back', 'relationship', 'welcomeBack'),
  defineMilestone('streak-7', 'relationship', 'streak7'),
  defineMilestone('streak-30', 'relationship', 'streak30'),

  // TEAM CONNECTION
  defineMilestone('full-circle', 'team', 'fullCircle', 6),
  defineMilestone('found-your-person', 'team', 'foundYourPerson', 10),
  defineMilestone('team-player', 'team', 'teamPlayer'),

  // CONVERSATION DEPTH
  defineMilestone('hundred-conversations', 'conversation', 'hundredConversations', 100),

  // HIDDEN DISCOVERIES
  defineMilestone('explorer', 'discovery', 'explorer', 5),
  defineMilestone('secret-keeper', 'discovery', 'secretKeeper', 12),
  defineMilestone('theme-seeker', 'discovery', 'themeSeeker', 3),

  // SWEET MOMENTS
  defineMilestone('gratitude', 'sweet', 'gratitude', 10),
  defineMilestone('celebration', 'sweet', 'celebration'),
  defineMilestone('brave', 'sweet', 'brave'),
  defineMilestone('consistent', 'sweet', 'consistent', 20),

  // PERSONA CONNECTIONS
  defineMilestone('ferni-bond', 'team', 'ferniBond', 10),
  defineMilestone('peter-scholar', 'team', 'peterScholar', 10),
  defineMilestone('alex-wordsmith', 'team', 'alexWordsmith', 10),
  defineMilestone('maya-builder', 'team', 'mayaBuilder', 10),
  defineMilestone('jordan-planner', 'team', 'jordanPlanner', 10),
  defineMilestone('nayan-sage', 'team', 'nayanSage', 10),

  // TIME & SEASONS
  defineMilestone('three-month', 'relationship', 'threeMonth', 90),
  defineMilestone('six-month', 'relationship', 'sixMonth', 180),
  defineMilestone('fifty-talks', 'conversation', 'fiftyTalks', 50),
];

export const EMAIL_MILESTONES = new Set<string>([
  'first-hello',
  'week-together',
  'month-of-growth',
  'three-month',
  'six-month',
  'one-year',
  'streak-7',
  'streak-30',
  'hundred-conversations',
  'fifty-talks',
]);

export const NOTIFY_MILESTONES = new Set<string>([
  'first-hello',
  'week-together',
  'month-of-growth',
  'three-month',
  'six-month',
  'one-year',
  'streak-7',
  'streak-30',
  'full-circle',
  'hundred-conversations',
  'fifty-talks',
]);

export const BIG_MILESTONES = new Set<string>([
  'one-year',
  'six-month',
  'streak-30',
  'hundred-conversations',
  'full-circle',
  'secret-keeper',
]);

export const PERSONA_MILESTONE_MAP: Record<string, MilestoneType> = {
  ferni: 'ferni-bond',
  peter: 'peter-scholar',
  alex: 'alex-wordsmith',
  maya: 'maya-builder',
  jordan: 'jordan-planner',
  nayan: 'nayan-sage',
};

export const MILESTONE_EXPRESSION_MAP: Record<string, string> = {
  // Relationship milestones
  'first-hello': 'wave',
  'week-together': 'warmGlow',
  'month-of-growth': 'hearts',
  'three-month': 'celebration',
  'six-month': 'celebration',
  'one-year': 'celebration',
  'welcome-back': 'wave',
  'streak-7': 'streakFire',
  'streak-30': 'trophy',

  // Team milestones
  'full-circle': 'celebration',
  'found-your-person': 'hearts',
  'team-player': 'highFive',

  // Persona bonds
  'ferni-bond': 'hearts',
  'peter-scholar': 'thinking',
  'alex-wordsmith': 'lightbulb',
  'maya-builder': 'growing',
  'jordan-planner': 'sparkle',
  'nayan-sage': 'thinking',

  // Conversation milestones
  'hundred-conversations': 'trophy',
  'fifty-talks': 'warmGlow',

  // Discovery milestones
  explorer: 'sparkle',
  'secret-keeper': 'celebration',
  'theme-seeker': 'lightbulb',

  // Sweet milestones
  gratitude: 'warmGlow',
  celebration: 'celebration',
  brave: 'hearts',
  consistent: 'streakFire',
};
