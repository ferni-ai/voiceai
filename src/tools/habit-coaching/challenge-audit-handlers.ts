/**
 * 30-day challenge and habit bundle handlers for habit coaching.
 *
 * @module habit-coaching/challenge-audit-handlers
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { PreferenceStorePort } from './behavior-change-handlers.js';
import { HABIT_BUNDLES } from './bundles.js';
import { THIRTY_DAY_CHALLENGES } from './challenges.js';
import { checkChallengeMilestones, getChallengeDayEncouragement } from './helpers.js';
import type { ThirtyDayChallenge } from './types.js';

export function handleStart30DayChallenge(
  userId: string,
  store: PreferenceStorePort,
  params: {
    challengeType: keyof typeof THIRTY_DAY_CHALLENGES;
    startDate?: string;
    intensity?: 'gentle' | 'moderate' | 'intensive';
  }
) {
  const intensity = params.intensity ?? 'moderate';
  const challenge = THIRTY_DAY_CHALLENGES[params.challengeType];
  const challengeData: ThirtyDayChallenge = {
    id: `challenge_${Date.now()}`,
    type: params.challengeType,
    name: challenge.name,
    startDate:
      params.startDate || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    currentDay: 0,
    intensity,
    completedDays: [],
    missedDays: [],
    notes: {},
  };

  store.setUserPreference(userId, `challenge_${params.challengeType}`, challengeData);
  store.setUserPreference(userId, 'activeChallenge', challengeData.id);
  getLogger().info(
    { userId, challengeType: params.challengeType, intensity },
    '🎯 30-day challenge started'
  );

  return {
    challenge: challenge.name,
    description: challenge.description,
    startDate: challengeData.startDate,
    duration: '30 days',
    intensity,
    week1Preview: challenge.weeks[0].theme,
    day1Action: challenge.weeks[0].days[0],
    commitment: challenge.commitment,
    tip: "The first week is about showing up. Don't worry about intensity yet.",
  };
}

export function handleGetTodaysChallengeAction(
  userId: string,
  store: PreferenceStorePort,
  challengeId?: string
) {
  const activeId = challengeId || (store.getUserPreference(userId, 'activeChallenge') as string);
  if (!activeId) return { error: 'No active challenge. Want to start one?' };

  let challengeData: ThirtyDayChallenge | null = null;
  for (const type of Object.keys(THIRTY_DAY_CHALLENGES)) {
    const data = store.getUserPreference(userId, `challenge_${type}`) as ThirtyDayChallenge;
    if (data && data.id === activeId) {
      challengeData = data;
      break;
    }
  }
  if (!challengeData) return { error: 'Challenge not found' };

  const startDate = new Date(challengeData.startDate);
  const dayNumber = Math.floor((Date.now() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  if (dayNumber < 1) {
    return {
      message: `Your challenge starts ${challengeData.startDate}. Get excited!`,
      daysUntilStart: Math.abs(dayNumber) + 1,
    };
  }
  if (dayNumber > 30) {
    return {
      message: 'Challenge complete! 🎉 How do you feel?',
      completedDays: challengeData.completedDays.length,
      successRate: `${Math.round((challengeData.completedDays.length / 30) * 100)}%`,
    };
  }

  const challenge = THIRTY_DAY_CHALLENGES[challengeData.type as keyof typeof THIRTY_DAY_CHALLENGES];
  const weekIndex = Math.floor((dayNumber - 1) / 7);
  const dayIndex = (dayNumber - 1) % 7;
  const week = challenge.weeks[Math.min(weekIndex, 3)];
  const todayAction = week.days[Math.min(dayIndex, week.days.length - 1)];

  return {
    day: dayNumber,
    week: weekIndex + 1,
    weekTheme: week.theme,
    todayAction,
    intensityNote: week.intensityNote,
    encouragement: getChallengeDayEncouragement(dayNumber),
    completedSoFar: challengeData.completedDays.length,
  };
}

export function handleLogChallengeDay(
  userId: string,
  store: PreferenceStorePort,
  params: {
    completed: boolean;
    notes?: string;
    difficulty?: 'easy' | 'moderate' | 'hard' | 'struggled';
  }
) {
  const activeId = store.getUserPreference(userId, 'activeChallenge') as string;
  if (!activeId) return { error: 'No active challenge' };

  for (const type of Object.keys(THIRTY_DAY_CHALLENGES)) {
    const data = store.getUserPreference(userId, `challenge_${type}`) as ThirtyDayChallenge;
    if (data && data.id === activeId) {
      const startDate = new Date(data.startDate);
      const dayNumber = Math.floor((Date.now() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;

      if (params.completed) data.completedDays.push(dayNumber);
      else data.missedDays.push(dayNumber);

      if (params.notes) {
        data.notes[dayNumber] = {
          notes: params.notes,
          difficulty: params.difficulty,
          completed: params.completed,
        };
      }

      data.currentDay = dayNumber;
      store.setUserPreference(userId, `challenge_${type}`, data);
      getLogger().info(
        { userId, day: dayNumber, completed: params.completed },
        '📅 Challenge day logged'
      );

      return {
        day: dayNumber,
        completed: params.completed,
        totalCompleted: data.completedDays.length,
        successRate: `${Math.round((data.completedDays.length / dayNumber) * 100)}%`,
        milestone: checkChallengeMilestones(dayNumber, data.completedDays.length),
        encouragement: params.completed
          ? getChallengeDayEncouragement(dayNumber)
          : 'Tomorrow is a new day. The streak matters less than showing up again.',
      };
    }
  }
  return { error: 'Challenge not found' };
}

export function handleGetHabitBundle(
  userId: string,
  params: { bundleType: keyof typeof HABIT_BUNDLES; availableMinutes?: number }
) {
  const bundle = HABIT_BUNDLES[params.bundleType];
  let selectedHabits = bundle.habits;
  if (params.availableMinutes && params.availableMinutes < bundle.totalMinutes) {
    selectedHabits = bundle.habits.filter((h) => h.priority === 'core');
  }

  getLogger().info(
    { userId, bundleType: params.bundleType, habits: selectedHabits.length },
    '📦 Habit bundle retrieved'
  );

  return {
    bundle: bundle.name,
    goal: bundle.goal,
    description: bundle.description,
    totalTime: `${bundle.totalMinutes} minutes (full) / ${bundle.coreMinutes} minutes (core only)`,
    habits: selectedHabits.map((h) => ({
      name: h.name,
      duration: `${h.minutes} min`,
      tinyVersion: h.tinyVersion,
      priority: h.priority,
      order: h.order,
    })),
    stackFormula: bundle.stackFormula,
    scienceNote: bundle.science,
    startTip:
      'Start with just the CORE habits at their TINY version. Add more only when those feel easy.',
    firstWeek: `Week 1: Just do "${selectedHabits.find((h) => h.priority === 'core')?.tinyVersion || selectedHabits[0].tinyVersion}"`,
  };
}
