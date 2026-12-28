/**
 * Core habit assessment, creation, tracking, and stacking handlers.
 *
 * @module habit-coaching/core-habit-handlers
 */

import { getLogger } from '../../utils/safe-logger.js';
import { GLIDEPATH_LEVELS, LIFE_DOMAINS, LIFE_STAGES } from './constants.js';
import {
  getUserCoachData,
  saveEnhancedHabit,
  saveHabitStack,
  saveUserCoachProfile,
  saveWeeklyReflection,
} from './storage.js';
import { HABIT_TEMPLATES } from './templates.js';
import type {
  EnhancedHabit,
  HabitStack,
  KeystoneHabit as _KeystoneHabit,
  LifeDomain,
  LifeStage,
} from './types.js';

export function handleAssessLifeDomains(
  userId: string,
  params: { lifeStage?: LifeStage; domainScores?: Record<string, number>; notes?: string }
) {
  const data = getUserCoachData(userId);
  if (params.lifeStage) data.lifeStage = params.lifeStage;

  if (params.domainScores) {
    const sorted = Object.entries(params.domainScores)
      .sort(([, a], [, b]) => a - b)
      .map(([domain]) => domain as LifeDomain);
    data.domainPriorities = sorted.slice(0, 4);

    saveWeeklyReflection(userId, {
      wins: [],
      challenges: [],
      insights: [
        `Domain scores assessed: ${Object.entries(params.domainScores)
          .map(([d, s]) => `${d}: ${s}`)
          .join(', ')}`,
      ],
      adjustments: params.notes ? [params.notes] : [],
    });
  }

  saveUserCoachProfile(userId, data);

  const stage = LIFE_STAGES[data.lifeStage];
  const lowDomains = data.domainPriorities.slice(0, 2);
  getLogger().info(
    { userId, lifeStage: data.lifeStage, priorities: data.domainPriorities },
    '🎯 Life assessment completed'
  );

  return {
    summary: `Life stage: ${stage.name}. Priority areas: ${lowDomains.map((d) => LIFE_DOMAINS[d].name).join(', ')}.`,
    recommendations: stage.priorities.slice(0, 3).map((p) => LIFE_DOMAINS[p as LifeDomain].name),
    challenges: stage.challenges,
    opportunities: stage.opportunities,
    suggestedFocus: lowDomains[0],
  };
}

export function handleRecommendHabits(
  userId: string,
  params: { domain: LifeDomain; difficulty?: 'beginner' | 'intermediate' | 'advanced' }
) {
  const difficulty = params.difficulty ?? 'beginner';
  const data = getUserCoachData(userId);
  const relevant = HABIT_TEMPLATES.filter(
    (t) =>
      t.domain === params.domain &&
      t.difficulty === difficulty &&
      t.goodFor.includes(data.lifeStage)
  );
  const sorted = relevant.sort((a, b) => (b.isKeystone ? 1 : 0) - (a.isKeystone ? 1 : 0));

  const recommendations = sorted.slice(0, 3).map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    tinyVersion: t.tinyVersion,
    benefits: t.benefits.slice(0, 3),
    isKeystone: t.isKeystone,
    timeRequired: `${t.timeRequired} min at full level, just ${t.habitLoop.routine.duration} min to start`,
  }));

  getLogger().info(
    { userId, domain: params.domain, recommendations: recommendations.length },
    '💡 Habit recommendations generated'
  );

  return {
    domain: LIFE_DOMAINS[params.domain].name,
    recommendations,
    tip: 'Start with the tiny version! Success builds momentum.',
  };
}

export function handleCreateEnhancedHabit(
  userId: string,
  params: {
    templateId?: string;
    name: string;
    domain: LifeDomain;
    tinyVersion: string;
    cue: string;
    celebration: string;
    frequency?: 'daily' | 'weekly' | 'monthly' | 'custom';
  }
) {
  const frequency = params.frequency ?? 'daily';
  const data = getUserCoachData(userId);
  const template = params.templateId
    ? HABIT_TEMPLATES.find((t) => t.id === params.templateId)
    : null;

  const isKeystone = Boolean(template?.isKeystone);
  const keystoneScore = isKeystone ? 7 : undefined;

  const habit: EnhancedHabit = {
    id: `habit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    userId,
    name: params.name,
    description: template?.description,
    domain: params.domain,
    currentLevel: 1,
    targetLevel: 5,
    levelStartDate: new Date(),
    levelHistory: [{ level: 1, achievedAt: new Date() }],
    habitLoop: {
      cue: { type: 'preceding_action', description: params.cue, specificity: params.cue },
      routine: { behavior: params.tinyVersion, duration: 2, difficulty: 'tiny' },
      reward: { intrinsic: 'Sense of accomplishment', celebration: params.celebration },
    },
    isKeystone,
    keystoneScore,
    cascadeEffects: template?.cascadeEffects,
    frequency,
    targetPerDay: 1,
    currentStreak: 0,
    longestStreak: 0,
    totalCompletions: 0,
    successRate: 0,
    isActive: true,
    isPaused: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    tags: [params.domain],
  };

  data.enhancedHabits.push(habit);
  if (habit.isKeystone) data.keystoneHabits.push(habit.id);

  saveEnhancedHabit(userId, habit);
  saveUserCoachProfile(userId, data);

  getLogger().info(
    { userId, habitId: habit.id, name: params.name, level: 1 },
    '✨ Enhanced habit created'
  );

  const level = GLIDEPATH_LEVELS[0];
  return {
    habitId: habit.id,
    name: params.name,
    level: level.name,
    instruction: level.description,
    yourVersion: params.tinyVersion,
    cue: params.cue,
    celebration: params.celebration,
    nextStep: `Just do this for ${level.duration}. The goal is showing up, not perfection.`,
    tip: 'Remember: the habit is the practice, not the result. Even 30 seconds counts!',
  };
}

export function handleLogHabitCompletion(
  userId: string,
  params: { habitId: string; completed: boolean }
) {
  const data = getUserCoachData(userId);
  const habit = data.enhancedHabits.find((h) => h.id === params.habitId);
  if (!habit) return { error: 'Habit not found' };

  habit.totalCompletions += params.completed ? 1 : 0;
  habit.currentStreak = params.completed ? habit.currentStreak + 1 : 0;
  habit.longestStreak = Math.max(habit.longestStreak, habit.currentStreak);
  habit.updatedAt = new Date();

  let leveledUp = false;
  const currentLevel = GLIDEPATH_LEVELS[habit.currentLevel - 1];
  const daysAtLevel = Math.floor(
    (Date.now() - habit.levelStartDate.getTime()) / (1000 * 60 * 60 * 24)
  );
  const minDaysForLevel = parseInt(currentLevel.duration.split('-')[0], 10) * 7;

  if (habit.currentStreak >= 14 && daysAtLevel >= minDaysForLevel && habit.currentLevel < 5) {
    habit.currentLevel++;
    habit.levelStartDate = new Date();
    habit.levelHistory.push({ level: habit.currentLevel, achievedAt: new Date() });
    leveledUp = true;
  }

  saveEnhancedHabit(userId, habit);
  getLogger().info(
    {
      userId,
      habitId: params.habitId,
      completed: params.completed,
      streak: habit.currentStreak,
      leveledUp,
    },
    '📊 Habit logged'
  );

  const response: Record<string, unknown> = {
    streak: habit.currentStreak,
    longestStreak: habit.longestStreak,
    level: habit.currentLevel,
    levelName: GLIDEPATH_LEVELS[habit.currentLevel - 1].name,
  };

  if (leveledUp) {
    const newLevel = GLIDEPATH_LEVELS[habit.currentLevel - 1];
    response.levelUp = {
      newLevel: newLevel.name,
      message: `🎉 You've leveled up to ${newLevel.name}! ${newLevel.description}`,
      newFocus: newLevel.focus,
    };
  }
  if (habit.currentStreak === 7) {
    response.milestone = "🔥 One week streak! You're building something real.";
  } else if (habit.currentStreak === 21) {
    response.milestone = '⭐ Three weeks! This is becoming who you are.';
  } else if (habit.currentStreak === 66) {
    response.milestone = '🏆 66 days! Research says this is when habits become automatic.';
  }
  return response;
}

export function handleCreateHabitStack(
  userId: string,
  params: {
    name: string;
    anchorHabit: string;
    newHabits: string[];
    timeOfDay: 'morning' | 'afternoon' | 'evening' | 'anytime';
  }
) {
  const data = getUserCoachData(userId);
  const stack: HabitStack = {
    id: `stack_${Date.now()}`,
    name: params.name,
    description: `After ${params.anchorHabit}, I will ${params.newHabits.join(', then ')}`,
    anchorHabit: params.anchorHabit,
    newHabits: params.newHabits,
    totalDuration: params.newHabits.length * 5,
    bestTimeOfDay: params.timeOfDay,
  };
  data.habitStacks.push(stack);
  saveHabitStack(userId, stack);

  getLogger().info(
    { userId, stackId: stack.id, habits: params.newHabits.length },
    '📚 Habit stack created'
  );
  return {
    stackId: stack.id,
    name: params.name,
    formula: stack.description,
    tip: 'Start with just the first habit in the stack. Add one at a time.',
    science: 'Habit stacking uses existing neural pathways to build new behaviors.',
  };
}
