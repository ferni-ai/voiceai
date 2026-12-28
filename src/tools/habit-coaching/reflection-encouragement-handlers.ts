/**
 * Weekly reflection, encouragement, and life stage handlers for habit coaching.
 *
 * @module habit-coaching/reflection-encouragement-handlers
 */

import { getLogger } from '../../utils/safe-logger.js';
import { LIFE_DOMAINS, LIFE_STAGES } from './constants.js';
import { getUserCoachData, saveUserCoachProfile, saveWeeklyReflection } from './storage.js';
import type { LifeDomain, LifeStage } from './types.js';

const ENCOURAGEMENT_MESSAGES: Record<string, string[]> = {
  struggling: [
    "Remember: every expert was once a beginner. The fact that you're trying matters.",
    "Habits aren't about perfection—they're about direction. You're pointed the right way.",
    "A bad day doesn't erase your progress. Rest if you need to, then begin again.",
    "The two-minute version still counts. What's the smallest step you can take today?",
  ],
  doing_well: [
    "You're building something real here. Your future self is going to thank you.",
    "This consistency is shaping who you're becoming. Keep going!",
    "You're proving to yourself what's possible. That's powerful.",
    'These small daily choices are adding up to big changes.',
  ],
  broke_streak: [
    'Streaks are tools, not goals. What matters is starting again right now.',
    'Missing once is an accident. Missing twice starts a new pattern. Get back today.',
    "Your streak ended, but your identity as someone who does this didn't.",
    'The best time to start was yesterday. The second best time is now.',
  ],
  milestone: [
    'You did it! This milestone is proof that you can do hard things.',
    "Look how far you've come. Remember when this felt impossible?",
    'This is what showing up every day creates. Celebrate this!',
    "You've just proven something to yourself that no one can take away.",
  ],
  starting_fresh: [
    'Every journey starts with a single step. Today is day one of something amazing.',
    "You don't have to be great to start. But you have to start to be great.",
    "Start so small it feels ridiculous. That's the secret.",
    "The you of tomorrow is being built by what you do today. Let's begin.",
  ],
};

function getEncouragement(avgStreak: number, wins: number): string {
  if (avgStreak > 30 && wins > 5) {
    return "You're absolutely crushing it! Your consistency is inspiring.";
  }
  if (avgStreak > 14) return "Incredible momentum! You're building real staying power.";
  if (avgStreak > 7) return "You're on a roll! Each day is strengthening these habits.";
  if (wins > 0) return 'Love seeing those wins! Every small victory matters.';
  return 'Every journey starts with a single step. Keep going!';
}

export function handleWeeklyReflection(
  userId: string,
  params: { wins: string[]; challenges: string[]; insights: string[]; adjustments?: string[] }
) {
  const adjustments = params.adjustments ?? [];
  const data = getUserCoachData(userId);
  saveWeeklyReflection(userId, {
    wins: params.wins,
    challenges: params.challenges,
    insights: params.insights,
    adjustments,
  });

  const activeHabits = data.enhancedHabits.filter((h) => h.isActive);
  const avgStreak =
    activeHabits.reduce((sum, h) => sum + h.currentStreak, 0) / (activeHabits.length || 1);
  const keystoneProgress =
    data.keystoneHabits.length > 0
      ? data.enhancedHabits.filter((h) => data.keystoneHabits.includes(h.id) && h.currentStreak > 0)
          .length / data.keystoneHabits.length
      : 0;

  getLogger().info({ userId, wins: params.wins.length, avgStreak }, '📝 Weekly reflection saved');
  return {
    summary: {
      activeHabits: activeHabits.length,
      avgStreak: Math.round(avgStreak),
      keystoneProgress: `${Math.round(keystoneProgress * 100)}%`,
    },
    wins: params.wins,
    topChallenge: params.challenges[0],
    keyInsight: params.insights[0],
    nextWeekFocus: adjustments[0] || 'Keep building on your wins!',
    encouragement: getEncouragement(avgStreak, params.wins.length),
  };
}

export function handleGetEncouragement(
  userId: string,
  situation: 'struggling' | 'doing_well' | 'broke_streak' | 'milestone' | 'starting_fresh'
) {
  getUserCoachData(userId);
  const options = ENCOURAGEMENT_MESSAGES[situation];
  const message = options[Math.floor(Math.random() * options.length)];
  getLogger().info({ userId, situation }, '💬 Encouragement provided');

  return {
    message,
    tip:
      situation === 'struggling'
        ? 'Focus on just today. Can you do the 2-minute version?'
        : 'Keep building! Small actions compound into extraordinary results.',
  };
}

export function handleSetLifeStage(userId: string, stage: LifeStage) {
  const data = getUserCoachData(userId);
  data.lifeStage = stage;
  const stageInfo = LIFE_STAGES[stage];
  saveUserCoachProfile(userId, data);

  getLogger().info({ userId, stage }, '🎯 Life stage set');
  return {
    stage: stageInfo.name,
    priorities: stageInfo.priorities.map((p) => LIFE_DOMAINS[p as LifeDomain].name),
    challenges: stageInfo.challenges,
    opportunities: stageInfo.opportunities,
    message: `Got it! As someone in the ${stageInfo.name} stage, I'll focus on what matters most to you right now.`,
  };
}
