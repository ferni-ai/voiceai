/**
 * Proactive Trigger Detection Engine
 *
 * Evaluates user activity, habit streaks/levels, challenge milestones,
 * mood trends, weekly reflections, and accountability needs to produce
 * proactive coaching triggers.
 */

import { isTeamByNeedEnabled } from '../../../../config/team-by-need-flag.js';
import {
  generateAccountabilityMessage,
  generateChallengeMilestoneMessage,
  generateComebackMessage,
  generateEncouragementMessage,
  generateLevelUpReadyMessage,
  generateSilenceMessage,
  generateStreakAtRiskMessage,
  generateStreakMilestoneMessage,
  generateWeeklyReflectionMessage,
} from './core-message-generators.js';
import type {
  DetectionContext,
  ProactiveMessage,
  ProactiveTrigger,
  ProactiveTriggerType,
} from './proactive-types.js';

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;
const STREAK_MILESTONES = [7, 14, 21, 30, 66, 100, 365];

function createTrigger(
  type: ProactiveTriggerType,
  userId: string,
  priority: 'low' | 'medium' | 'high' | 'urgent',
  data: Record<string, unknown>,
  now: Date
): ProactiveTrigger {
  return {
    id: `trigger_${now.getTime()}_${Math.random().toString(36).substring(2, 7)}`,
    type,
    userId,
    priority,
    habitId: data.habitId as string | undefined,
    challengeId: data.challengeId as string | undefined,
    data,
    detectedAt: now,
    message: data.message as ProactiveMessage,
    dismissed: false,
    actedOn: false,
  };
}

function detectSilenceTriggers(
  context: DetectionContext,
  now: Date,
  triggers: ProactiveTrigger[]
): void {
  if (!context.lastActivity) return;

  const daysSinceActivity = Math.floor(
    (now.getTime() - context.lastActivity.getTime()) / MS_PER_DAY
  );

  if (daysSinceActivity >= 3 && daysSinceActivity < 7) {
    triggers.push(
      createTrigger(
        'silence_check_in',
        context.userId,
        'medium',
        {
          daysSince: daysSinceActivity,
          message: generateSilenceMessage(daysSinceActivity, context.tendency),
        },
        now
      )
    );
  } else if (daysSinceActivity >= 7) {
    triggers.push(
      createTrigger(
        'comeback_opportunity',
        context.userId,
        'high',
        {
          daysSince: daysSinceActivity,
          message: generateComebackMessage(daysSinceActivity, context.tendency),
        },
        now
      )
    );
  }
}

function detectHabitAndChallengeTriggers(
  context: DetectionContext,
  now: Date,
  triggers: ProactiveTrigger[]
): void {
  // STREAK AT RISK (none under TEAM_BY_NEED: no streak nudges)
  for (const habit of isTeamByNeedEnabled() ? [] : context.activeHabits) {
    if (!habit.lastCompletion) continue;
    const hoursSinceCompletion = (now.getTime() - habit.lastCompletion.getTime()) / MS_PER_HOUR;

    // If it's been 20+ hours and they have a streak worth protecting
    if (hoursSinceCompletion >= 20 && hoursSinceCompletion < 28 && habit.currentStreak >= 3) {
      triggers.push(
        createTrigger(
          'streak_at_risk',
          context.userId,
          'high',
          {
            habitId: habit.id,
            habitName: habit.name,
            currentStreak: habit.currentStreak,
            hoursLeft: Math.round(28 - hoursSinceCompletion),
            message: generateStreakAtRiskMessage(habit.name, habit.currentStreak, context.tendency),
          },
          now
        )
      );
    }
  }

  // STREAK MILESTONES
  for (const habit of context.activeHabits) {
    if (STREAK_MILESTONES.includes(habit.currentStreak)) {
      triggers.push(
        createTrigger(
          'streak_milestone',
          context.userId,
          'high',
          {
            habitId: habit.id,
            habitName: habit.name,
            streak: habit.currentStreak,
            message: generateStreakMilestoneMessage(habit.name, habit.currentStreak),
          },
          now
        )
      );
    }
  }

  // CHALLENGE MILESTONES
  if (context.activeChallenge) {
    const { currentDay, completedDays } = context.activeChallenge;
    if (currentDay === 7 || currentDay === 14 || currentDay === 21 || currentDay === 30) {
      triggers.push(
        createTrigger(
          'challenge_milestone',
          context.userId,
          'high',
          {
            challengeId: context.activeChallenge.id,
            day: currentDay,
            completed: completedDays,
            message: generateChallengeMilestoneMessage(
              currentDay,
              completedDays,
              context.activeChallenge.type
            ),
          },
          now
        )
      );
    }
  }

  // LEVEL UP READY
  for (const habit of context.activeHabits) {
    if (habit.successRate >= 85 && habit.currentStreak >= 14 && habit.level < 5) {
      triggers.push(
        createTrigger(
          'level_up_ready',
          context.userId,
          'medium',
          {
            habitId: habit.id,
            habitName: habit.name,
            currentLevel: habit.level,
            message: generateLevelUpReadyMessage(habit.name, habit.level),
          },
          now
        )
      );
    }
  }
}

function detectWellbeingAndAccountabilityTriggers(
  context: DetectionContext,
  now: Date,
  triggers: ProactiveTrigger[]
): void {
  // MOOD TREND
  if (context.recentMoods.length >= 3) {
    const recentMoodValues = context.recentMoods
      .slice(-3)
      .map((m) =>
        m.mood === 'great'
          ? 5
          : m.mood === 'good'
            ? 4
            : m.mood === 'okay'
              ? 3
              : m.mood === 'low'
                ? 2
                : 1
      );
    const avgMood = recentMoodValues.reduce((a, b) => a + b, 0) / recentMoodValues.length;

    if (avgMood < 2.5) {
      triggers.push(
        createTrigger(
          'encouragement_needed',
          context.userId,
          'high',
          {
            avgMood,
            message: generateEncouragementMessage(context.tendency),
          },
          now
        )
      );
    }
  }

  // WEEKLY REFLECTION DUE
  if (context.weeklyReflectionsDue) {
    triggers.push(
      createTrigger(
        'weekly_reflection_due',
        context.userId,
        'medium',
        {
          message: generateWeeklyReflectionMessage(),
        },
        now
      )
    );
  }

  // ACCOUNTABILITY REMINDER (especially for Obligers)
  if (context.tendency === 'obliger' && context.lastActivity) {
    const daysSince = Math.floor((now.getTime() - context.lastActivity.getTime()) / MS_PER_DAY);
    if (daysSince >= 2) {
      triggers.push(
        createTrigger(
          'accountability_reminder',
          context.userId,
          'high',
          {
            daysSince,
            message: generateAccountabilityMessage(daysSince),
          },
          now
        )
      );
    }
  }
}

/**
 * Detect all proactive triggers for a user
 */
export function detectProactiveTriggers(context: DetectionContext): ProactiveTrigger[] {
  const triggers: ProactiveTrigger[] = [];
  const now = new Date();

  detectSilenceTriggers(context, now, triggers);
  detectHabitAndChallengeTriggers(context, now, triggers);
  detectWellbeingAndAccountabilityTriggers(context, now, triggers);

  return triggers;
}
