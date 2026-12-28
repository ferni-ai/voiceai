/**
 * Habit troubleshooting, mood/energy tracking, life transitions, and motivation handlers.
 *
 * @module habit-coaching/coaching-support-handlers
 */

import { lengthsOf } from '../../utils/reply-for-log.js';
import { getLogger } from '../../utils/safe-logger.js';
import type { PreferenceStorePort } from './behavior-change-handlers.js';
import {
  analyzeMoodPatterns,
  diagnoseHabitFailure,
  getMoodBasedTip,
  getMotivationalContent,
} from './helpers.js';
import { LIFE_TRANSITION_SUPPORT } from './transitions.js';
import type { MoodLog } from './types.js';

export function handleTroubleshootHabit(
  userId: string,
  params: {
    habit: string;
    attempts?: number;
    failurePoint: 'never_start' | 'start_then_stop' | 'inconsistent' | 'hate_it' | 'forget';
    currentCue?: string;
    currentReward?: string;
  }
) {
  const diagnosis = diagnoseHabitFailure(
    params.failurePoint,
    params.currentCue,
    params.currentReward
  );
  getLogger().info(
    {
      userId,
      ...lengthsOf({ habit: params.habit }),
      failurePoint: params.failurePoint,
      diagnosis: diagnosis.issue,
    },
    '🔍 Habit troubleshooting'
  );

  return {
    habit: params.habit,
    diagnosis: {
      likelyIssue: diagnosis.issue,
      explanation: diagnosis.explanation,
      behaviorScienceInsight: diagnosis.science,
    },
    fixes: diagnosis.fixes,
    reframedHabit: diagnosis.reframe,
    nextStep: diagnosis.nextStep,
    encouragement:
      params.attempts && params.attempts > 2
        ? `You've tried ${params.attempts} times - that's not failure, that's data. Now we know what doesn't work.`
        : "The fact that you're troubleshooting shows you're serious about this. Let's figure it out.",
  };
}

export function handleLogMoodEnergy(
  userId: string,
  store: PreferenceStorePort,
  params: {
    mood: 'great' | 'good' | 'okay' | 'low' | 'struggling';
    energy: 'high' | 'moderate' | 'low' | 'depleted';
    timeOfDay: 'morning' | 'midday' | 'afternoon' | 'evening' | 'night';
    habitsCompletedToday?: string[];
    notes?: string;
  }
) {
  const moodLogs = (store.getUserPreference(userId, 'moodLogs') as MoodLog[]) || [];
  const entry: MoodLog = {
    id: `mood_${Date.now()}`,
    date: new Date().toISOString(),
    mood: params.mood,
    energy: params.energy,
    timeOfDay: params.timeOfDay,
    habitsCompleted: params.habitsCompletedToday || [],
    notes: params.notes,
  };
  moodLogs.push(entry);
  store.setUserPreference(userId, 'moodLogs', moodLogs);

  const recentLogs = moodLogs.filter((l) => {
    const logDate = l.timestamp || l.date || '';
    return Date.now() - new Date(logDate).getTime() < 14 * 24 * 60 * 60 * 1000;
  });
  const patterns = analyzeMoodPatterns(recentLogs);

  getLogger().info({ userId, mood: params.mood, energy: params.energy }, '😊 Mood/energy logged');
  return {
    logged: { mood: params.mood, energy: params.energy, time: params.timeOfDay },
    patterns: patterns.insights.length > 0 ? patterns : null,
    correlations: patterns.habitCorrelations,
    tip: getMoodBasedTip(params.mood, params.energy, params.timeOfDay),
  };
}

export function handleSupportLifeTransition(
  userId: string,
  params: {
    transition: keyof typeof LIFE_TRANSITION_SUPPORT;
    currentHabitStatus: 'maintaining' | 'struggling' | 'abandoned';
  }
) {
  const support = LIFE_TRANSITION_SUPPORT[params.transition];
  getLogger().info(
    { userId, transition: params.transition, status: params.currentHabitStatus },
    '🔄 Life transition support'
  );

  return {
    transition: support.name,
    validation: support.validation,
    whatToExpect: support.expectations,
    habitAdvice: {
      protect: support.habitsToProtect,
      pause: support.habitsToPause,
      add: support.habitsToAdd,
    },
    priorityOrder: support.priorityOrder,
    timeframe: support.adjustmentPeriod,
    selfCareReminder: support.selfCareNote,
    encouragement:
      params.currentHabitStatus === 'abandoned'
        ? "Your habits aren't gone - they're on pause. When you're ready, we'll rebuild. No shame."
        : params.currentHabitStatus === 'struggling'
          ? "The fact that you're even thinking about habits during this shows incredible self-awareness."
          : "You're maintaining habits through a major change. That's extraordinary.",
  };
}

export function handleGetMotivation(
  userId: string,
  params: {
    motivationType:
      'science_fact' | 'success_story' | 'pep_talk' | 'reframe' | 'why_reminder' | 'future_self';
    context?: string;
    currentStruggle?: string;
  }
) {
  const motivation = getMotivationalContent(
    params.motivationType,
    params.context,
    params.currentStruggle
  );
  getLogger().info({ userId, type: params.motivationType }, '💪 Motivation delivered');

  return {
    type: params.motivationType,
    message: motivation.message,
    source: motivation.source,
    actionPrompt: motivation.action,
    followUp: motivation.followUp,
  };
}
