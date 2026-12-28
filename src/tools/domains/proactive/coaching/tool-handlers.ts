/**
 * Proactive Coaching Tool Handlers
 *
 * Pure business logic for Maya's proactive coaching tools (opportunity detection,
 * message generation, follow-up scheduling/retrieval/completion, and celebrations).
 */

import { getLogger } from '../../../../utils/safe-logger.js';
import { lengthsOf } from '../../../../utils/reply-for-log.js';
import { getProductivityStore } from '../../../../services/stores/productivity-store.js';
import {
  generateComebackMessage,
  generateEncouragementMessage,
  generateSilenceMessage,
  generateStreakAtRiskMessage,
  generateWeeklyReflectionMessage,
} from './core-message-generators.js';
import type { DetectionContext, ProactiveMessage, ScheduledFollowUp } from './proactive-types.js';
import { detectProactiveTriggers } from './trigger-detector.js';

const CELEBRATIONS: Record<string, string[]> = {
  streak_milestone: [
    '🎉 STOP EVERYTHING! This deserves a celebration!',
    "🌟 Do you hear that? That's the sound of progress!",
    '🔥 This streak is ON FIRE!',
  ],
  challenge_complete: [
    '🏆 YOU DID IT! The whole challenge!',
    "🎊 30 days. Done. You're incredible!",
    '✨ Challenge: CRUSHED!',
  ],
  level_up: ["📈 LEVEL UP! You've evolved!", '⬆️ New level unlocked!', '🌱➡️🌳 Growth achieved!'],
  comeback: [
    '🦋 THE COMEBACK IS REAL!',
    "💪 You're back! That takes courage!",
    '🌅 New chapter, same champion!',
  ],
  first_habit: [
    '🌱 Your first habit! Everything starts here!',
    '✨ You just planted a seed!',
    '🚀 And so it begins!',
  ],
  consistency: [
    '📊 Consistency is your superpower!',
    '🎯 Showing up is everything!',
    '💎 Reliability unlocked!',
  ],
  breakthrough: [
    '💡 BREAKTHROUGH MOMENT!',
    '🔓 Something just clicked!',
    "⚡ That's a game-changer!",
  ],
  life_win: [
    '🌟 Life win! This matters!',
    "❤️ I'm so proud of you!",
    "🙌 YES! This is what it's all about!",
  ],
};

const TIMING_DAYS_MAP: Record<string, number> = {
  tomorrow: 1,
  in_3_days: 3,
  next_week: 7,
  in_2_weeks: 14,
  next_month: 30,
};

export function handleCheckForProactiveOpportunities(userId: string, now: Date) {
  const store = getProductivityStore();

  const habits = store.getUserEnhancedHabits(userId);
  const profile = store.getHabitCoachProfile(userId);
  const tendency = store.getUserPreference(userId, 'fourTendency') as string | undefined;
  const moodLogs =
    (store.getUserPreference(userId, 'moodLogs') as Array<{
      mood: string;
      energy: string;
      date: string;
    }>) || [];
  const lastReflection = store.getUserWeeklyReflections(userId)[0];

  const context: DetectionContext = {
    userId,
    tendency,
    lifeStage: profile?.lifeStage,
    lastActivity:
      habits.length > 0
        ? new Date(Math.max(...habits.map((h) => new Date(h.updatedAt).getTime())))
        : undefined,
    activeHabits: habits
      .filter((h) => h.isActive)
      .map((h) => ({
        id: h.id,
        name: h.name,
        currentStreak: h.currentStreak,
        lastCompletion: h.updatedAt ? new Date(h.updatedAt) : undefined,
        level: h.currentLevel,
        successRate: h.successRate,
      })),
    activeChallenge: undefined,
    recentMoods: moodLogs.slice(-5).map((m) => ({
      mood: m.mood,
      energy: m.energy,
      date: new Date(m.date),
    })),
    weeklyReflectionsDue:
      !lastReflection ||
      now.getTime() - new Date(lastReflection.date).getTime() > 7 * 24 * 60 * 60 * 1000,
  };

  const triggers = detectProactiveTriggers(context);

  const priorityOrder = { urgent: 0, high: 1, medium: 2, low: 3 };
  triggers.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  getLogger().info({ userId, triggers: triggers.length }, '🎯 Proactive opportunities detected');

  if (triggers.length === 0) {
    return {
      hasOpportunities: false,
      message: 'No specific proactive moments right now. User is on track!',
    };
  }

  const topTrigger = triggers[0];

  return {
    hasOpportunities: true,
    topPriority: {
      type: topTrigger.type,
      priority: topTrigger.priority,
      message: topTrigger.message,
    },
    otherTriggers: triggers.slice(1, 4).map((t) => ({
      type: t.type,
      priority: t.priority,
    })),
    suggestion: `Lead with: "${topTrigger.message.opener}"`,
  };
}

export function handleGenerateProactiveMessage(
  userId: string,
  triggerType: string,
  context?: string
) {
  const store = getProductivityStore();
  const tendency = store.getUserPreference(userId, 'fourTendency') as string | undefined;

  let message: ProactiveMessage;

  switch (triggerType) {
    case 'silence_check_in':
      message = generateSilenceMessage(3, tendency);
      break;
    case 'streak_at_risk':
      message = generateStreakAtRiskMessage(context || 'habit', 7, tendency);
      break;
    case 'encouragement_needed':
      message = generateEncouragementMessage(tendency);
      break;
    case 'weekly_reflection_due':
      message = generateWeeklyReflectionMessage();
      break;
    case 'comeback_opportunity':
      message = generateComebackMessage(7, tendency);
      break;
    default:
      message = {
        opener: 'Hey there!',
        body: 'Just checking in to see how things are going with your habits.',
        question: "What's on your mind?",
        tone: 'warm',
      };
  }

  getLogger().info({ userId, triggerType }, '💬 Proactive message generated');

  return {
    message,
    tendencyAdjusted: !!tendency,
    tip:
      tendency === 'obliger'
        ? 'This user needs external accountability. Be direct about check-ins.'
        : tendency === 'rebel'
          ? 'Frame as choice and identity, not obligation.'
          : tendency === 'questioner'
            ? 'Include reasoning and evidence.'
            : 'Standard warm approach.',
  };
}

export function handleScheduleFollowUp(
  userId: string,
  params: { reason: string; timing: string; habitId?: string; priority?: string },
  now: Date
) {
  const { reason, timing, habitId, priority = 'medium' } = params;
  const store = getProductivityStore();

  const daysUntil = TIMING_DAYS_MAP[timing];
  const followUpDate = new Date(now.getTime());
  followUpDate.setDate(followUpDate.getDate() + daysUntil);

  const followUps =
    (store.getUserPreference(userId, 'scheduledFollowUps') as ScheduledFollowUp[]) || [];

  const newFollowUp: ScheduledFollowUp = {
    id: `followup_${now.getTime()}`,
    reason,
    date: followUpDate.toISOString(),
    habitId,
    priority,
    completed: false,
  };

  followUps.push(newFollowUp);
  store.setUserPreference(userId, 'scheduledFollowUps', followUps);

  getLogger().info(
    { userId, ...lengthsOf({ reason }), timing, date: followUpDate.toISOString() },
    '📅 Follow-up scheduled'
  );

  return {
    scheduled: true,
    date: followUpDate.toISOString().split('T')[0],
    daysUntil,
    reason,
    message: `I'll check in ${timing.replace('_', ' ')} about: ${reason}`,
  };
}

export function handleGetPendingFollowUps(userId: string, now: Date) {
  const store = getProductivityStore();
  const followUps =
    (store.getUserPreference(userId, 'scheduledFollowUps') as ScheduledFollowUp[]) || [];

  const due = followUps.filter((f) => !f.completed && new Date(f.date) <= now);
  const upcoming = followUps.filter((f) => !f.completed && new Date(f.date) > now);

  getLogger().info({ userId, due: due.length, upcoming: upcoming.length }, '📋 Follow-ups checked');

  return {
    dueNow: due.map((f) => ({
      id: f.id,
      reason: f.reason,
      scheduledFor: f.date,
      priority: f.priority,
    })),
    upcomingCount: upcoming.length,
    suggestion:
      due.length > 0 ? `Follow up on: "${due[0].reason}"` : 'No follow-ups due right now.',
  };
}

export function handleCompleteFollowUp(userId: string, followUpId: string, outcome?: string) {
  const store = getProductivityStore();
  const followUps =
    (store.getUserPreference(userId, 'scheduledFollowUps') as ScheduledFollowUp[]) || [];

  const index = followUps.findIndex((f) => f.id === followUpId);
  if (index >= 0) {
    followUps[index].completed = true;
    if (outcome) {
      followUps[index].outcome = outcome;
    }
    store.setUserPreference(userId, 'scheduledFollowUps', followUps);
  }

  getLogger().info({ userId, followUpId }, '✅ Follow-up completed');

  return {
    completed: index >= 0,
    message: index >= 0 ? 'Follow-up marked as complete.' : 'Follow-up not found.',
  };
}

export function handleCelebrateAchievement(
  userId: string,
  achievementType: string,
  details: string
) {
  const options = CELEBRATIONS[achievementType] || CELEBRATIONS.life_win;
  const celebration = options[Math.floor(Math.random() * options.length)];

  getLogger().info(
    { userId, achievementType, ...lengthsOf({ details }) },
    '🎉 Achievement celebrated'
  );

  return {
    celebration,
    details,
    followUp: "Let's capture this moment. What does this mean to you?",
    suggestion: 'Consider scheduling a follow-up to keep this momentum going.',
  };
}
