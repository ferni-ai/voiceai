/**
 * Sanctuary Time Context, Defaults & Command Transforms
 *
 * @module ui/sanctuary/defaults
 */

import { formatDate, t } from '../../i18n/index.js';
import type { Command } from '../commands.ui.js';
import { TIME_GREETINGS } from './constants.js';
import type {
  BetterThanHumanInsight,
  GuidedPractice,
  Inspiration,
  PracticeCategory,
  TimeContext,
} from './types.js';

export function getTimeContext(): TimeContext {
  const now = new Date();
  const hour = now.getHours();
  const dayOfWeek = formatDate(now, { weekday: 'long' });
  const dayNum = now.getDay();
  const isWeekend = dayNum === 0 || dayNum === 6;

  let period: TimeContext['period'];
  if (hour >= 5 && hour < 12) period = 'morning';
  else if (hour >= 12 && hour < 17) period = 'afternoon';
  else if (hour >= 17 && hour < 21) period = 'evening';
  else period = 'night';

  return { period, dayOfWeek, isWeekend };
}

export function getGreeting(time: TimeContext): string {
  const greetingKeys = TIME_GREETINGS[time.period];
  const keyIndex = Math.floor(Math.random() * greetingKeys.length);
  const key = greetingKeys[keyIndex] ?? greetingKeys[0] ?? 'sanctuary.greetingMorning.0';
  return t(key);
}

function mapCategoryToPractice(category: string): PracticeCategory {
  const mapping: Record<string, PracticeCategory> = {
    'check-in': 'ground',
    reflection: 'reflect',
    action: 'explore',
    review: 'reflect',
    planning: 'grow',
  };
  return mapping[category] ?? 'ground';
}

export function transformCommandsToPractices(
  commands: Command[],
  personaId: string
): GuidedPractice[] {
  return commands.map((cmd) => ({
    id: cmd.id,
    name: cmd.name,
    description: cmd.description,
    category: mapCategoryToPractice(cmd.category),
    personaId,
    prompt: cmd.description,
    icon: cmd.icon,
  }));
}

export function getDefaultInsights(unavailable = false): BetterThanHumanInsight[] {
  const key = unavailable ? 'sanctuary.insightsUnavailable' : 'sanctuary.noInsightsYet';
  return [
    {
      id: unavailable ? 'insights-unavailable' : 'no-insights-yet',
      type: 'observation',
      icon: 'observation',
      title: t(`${key}Title`),
      description: t(`${key}Desc`),
    },
  ];
}

export function getDefaultPractices(): GuidedPractice[] {
  const time = getTimeContext();
  const practices: GuidedPractice[] = [];

  if (time.period === 'morning') {
    practices.push({
      id: 'morning-intention',
      name: t('sanctuary.practiceSetYourIntention'),
      description: t('sanctuary.practiceSetYourIntentionDesc'),
      category: 'ground',
      duration: t('sanctuary.durationRange', { min: 3, max: 5 }),
      personaId: 'ferni',
      prompt: t('sanctuary.practicePrompt.dailyCheckin'),
      recommended: true,
      recommendedReason: t('sanctuary.reasonMorning'),
    });
  }

  practices.push(
    {
      id: 'gratitude',
      name: t('sanctuary.practiceGratitudeMoment'),
      description: t('sanctuary.practiceGratitudeMomentDesc'),
      category: 'reflect',
      duration: t('sanctuary.durationRange', { min: 2, max: 3 }),
      personaId: 'ferni',
      prompt: t('sanctuary.practicePrompt.gratitude'),
    },
    {
      id: 'brainstorm',
      name: t('sanctuary.practiceThinkItThrough'),
      description: t('sanctuary.practiceThinkItThroughDesc'),
      category: 'explore',
      duration: t('sanctuary.durationRange', { min: 5, max: 10 }),
      personaId: 'ferni',
      prompt: t('sanctuary.practicePrompt.brainstorm'),
    },
    {
      id: 'weekly-review',
      name: t('sanctuary.practiceWeeklyReflection'),
      description: t('sanctuary.practiceWeeklyReflectionDesc'),
      category: 'reflect',
      duration: t('sanctuary.durationRange', { min: 10, max: 15 }),
      personaId: 'ferni',
      prompt: t('sanctuary.practicePrompt.weeklyReview'),
    }
  );

  if (time.period === 'evening' || time.period === 'night') {
    practices.push({
      id: 'wind-down',
      name: t('sanctuary.practiceWindDown'),
      description: t('sanctuary.practiceWindDownDesc'),
      category: 'ground',
      duration: t('sanctuary.durationMinutes', { count: 5 }),
      personaId: 'ferni',
      prompt: t('sanctuary.practicePrompt.windDown'),
      recommended: true,
      recommendedReason: t('sanctuary.reasonEvening'),
    });
  }

  return practices;
}

export function getInspirations(time: TimeContext): Inspiration[] {
  const inspirations: Inspiration[] = [];

  if (time.period === 'morning') {
    inspirations.push({
      id: 'morning-wisdom',
      type: 'wisdom',
      content: t('sanctuary.wisdomMorning'),
      personaId: 'ferni',
    });
  } else if (time.period === 'evening') {
    inspirations.push({
      id: 'evening-wisdom',
      type: 'wisdom',
      content: t('sanctuary.wisdomEvening'),
      personaId: 'maya',
    });
  }

  inspirations.push(
    {
      id: 'quote-1',
      type: 'quote',
      content: t('sanctuary.quotePresentMoment'),
      source: 'Thich Nhat Hanh',
    },
    {
      id: 'nudge-1',
      type: 'nudge',
      content: t('sanctuary.nudgeAlwaysHere'),
      personaId: 'ferni',
    }
  );

  return inspirations;
}
