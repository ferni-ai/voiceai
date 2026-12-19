/**
 * Habit Survival Analyzer execution handlers for Predictive Personal Modeling.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { HabitSurvivalAnalysis } from '../types.js';
import {
  getUserIdFromContext,
  loadHabits,
  saveHabit,
  type HabitRecord,
} from '../firestore-persistence.js';
import { SECTION_DIVIDER, habitStore } from './store.js';

const log = getLogger();

function buildSurvivalCurve(completionRate: number): HabitSurvivalAnalysis['survivalCurve'] {
  return [
    { day: 7, probability: completionRate > 80 ? 90 : completionRate > 50 ? 70 : 40 },
    { day: 14, probability: completionRate > 80 ? 85 : completionRate > 50 ? 55 : 25 },
    { day: 30, probability: completionRate > 80 ? 75 : completionRate > 50 ? 40 : 15 },
    { day: 66, probability: completionRate > 80 ? 65 : completionRate > 50 ? 30 : 10 },
    { day: 90, probability: completionRate > 80 ? 60 : completionRate > 50 ? 25 : 8 },
  ];
}

function buildRiskPeriods(daysSinceStart: number): HabitSurvivalAnalysis['riskPeriods'] {
  const periods: HabitSurvivalAnalysis['riskPeriods'] = [];
  if (daysSinceStart < 7) {
    periods.push({ period: 'Days 3-7', risk: 'high', reason: 'Initial motivation fading' });
  }
  if (daysSinceStart < 21) {
    periods.push({ period: 'Days 14-21', risk: 'high', reason: 'The "21-day myth" danger zone' });
  }
  periods.push({
    period: 'After disruptions',
    risk: 'medium',
    reason: 'Travel, illness, holidays',
  });
  return periods;
}

function formatHabitSurvivalReport(
  habit: HabitRecord,
  daysSinceStart: number,
  completionRate: number,
  analysis: Pick<HabitSurvivalAnalysis, 'survivalCurve' | 'riskPeriods'>,
  currentSurvival: number
): string {
  const breakCount = habit.breaks.length;
  return [
    `📊 **HABIT SURVIVAL ANALYSIS: ${habit.name.toUpperCase()}**`,
    '',
    SECTION_DIVIDER,
    '📈 **CURRENT STATUS**',
    SECTION_DIVIDER,
    '',
    `• Days tracked: ${String(Math.round(daysSinceStart))}`,
    `• Current streak: ${String(habit.streak)}`,
    `• Longest streak: ${String(habit.longestStreak)}`,
    `• Completion rate: ${completionRate.toFixed(0)}%`,
    `• Total breaks: ${String(breakCount)}`,
    '',
    SECTION_DIVIDER,
    `🎯 **SURVIVAL PROBABILITY: ${String(currentSurvival)}%**`,
    SECTION_DIVIDER,
    '',
    '**Survival Curve (probability of still doing this habit):**',
    '',
    ...analysis.survivalCurve.map((s) => {
      const filled = Math.round(s.probability / 10);
      const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
      const marker = s.day <= daysSinceStart ? ' ← YOU ARE HERE' : '';
      return `Day ${String(s.day).padStart(2)}: ${bar} ${String(s.probability)}%${marker}`;
    }),
    '',
    SECTION_DIVIDER,
    '⚠️ **RISK PERIODS**',
    SECTION_DIVIDER,
    '',
    ...analysis.riskPeriods.map((r) => `• **${r.period}** (${r.risk} risk): ${r.reason}`),
    '',
    SECTION_DIVIDER,
    '💪 **SURVIVAL FACTORS**',
    SECTION_DIVIDER,
    '',
    completionRate > 70
      ? '✅ Strong consistency - major survival factor'
      : '⚠️ Consistency needs work',
    habit.longestStreak >= 14 ? '✅ Proven ability to maintain streaks' : '⚠️ Build longer streaks',
    breakCount < 3 ? '✅ Few breaks - good recovery' : '⚠️ Multiple breaks - address root cause',
    '',
    SECTION_DIVIDER,
    '🔧 **TO IMPROVE SURVIVAL**',
    SECTION_DIVIDER,
    '',
    '• Make it smaller (2-minute version for bad days)',
    '• Stack it with an existing habit',
    '• Prepare for risk periods in advance',
    "• One break doesn't kill a habit - immediate restart does",
  ].join('\n');
}

export async function executeRecordHabit(
  params: { habitName: string; completed: boolean; notes?: string },
  ctx: unknown
): Promise<string> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const userHabits = habitStore.get(userId) ?? [];
  let habit = userHabits.find((h) => h.name.toLowerCase() === params.habitName.toLowerCase());

  if (habit === undefined) {
    habit = {
      id: `habit_${String(Date.now())}`,
      name: params.habitName,
      type: 'custom',
      startDate: new Date(),
      streak: params.completed ? 1 : 0,
      longestStreak: params.completed ? 1 : 0,
      completions: params.completed ? [new Date()] : [],
      breaks: params.completed ? [] : [{ date: new Date(), reason: params.notes }],
      status: 'active',
    };
    userHabits.push(habit);
  } else if (params.completed) {
    habit.streak += 1;
    habit.longestStreak = Math.max(habit.longestStreak, habit.streak);
    habit.completions.push(new Date());
  } else {
    habit.breaks.push({ date: new Date(), reason: params.notes });
    habit.streak = 0;
  }

  habitStore.set(userId, userHabits);
  try {
    await saveHabit(userId, habit);
  } catch {
    // Best-effort Firestore sync; in-memory habit tracking still succeeds
  }

  return [
    params.completed
      ? `✅ ${params.habitName} completed!`
      : `📝 ${params.habitName} break recorded`,
    '',
    `🔥 Current streak: ${String(habit.streak)} days`,
    `🏆 Longest streak: ${String(habit.longestStreak)} days`,
    `📊 Total completions: ${String(habit.completions.length)}`,
    '',
    habit.completions.length >= 14
      ? 'Ready for habit survival analysis!'
      : `${String(14 - habit.completions.length)} more days until survival prediction.`,
  ].join('\n');
}

export async function executeAnalyzeHabitSurvival(
  params: { habitName: string },
  ctx: unknown
): Promise<string> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let userHabits = habitStore.get(userId) ?? [];
  if (userHabits.length === 0) {
    try {
      const persisted = await loadHabits(userId);
      if (persisted.length > 0) {
        userHabits = persisted;
        habitStore.set(userId, persisted);
      }
    } catch {
      // Fallback to in-memory habits when Firestore is unavailable
    }
  }

  const habit = userHabits.find((h) =>
    h.name.toLowerCase().includes(params.habitName.toLowerCase())
  );

  if (habit === undefined) {
    return [
      '📊 **HABIT SURVIVAL ANALYSIS**',
      '',
      `I don't have data on "${params.habitName}".`,
      '',
      'Your tracked habits:',
      ...userHabits.map((h) => `• ${h.name} (${String(h.streak)} day streak)`),
    ].join('\n');
  }

  const daysSinceStart = (Date.now() - habit.startDate.getTime()) / (1000 * 60 * 60 * 24);
  const completionRate = daysSinceStart > 0 ? (habit.completions.length / daysSinceStart) * 100 : 0;
  const survivalCurve = buildSurvivalCurve(completionRate);
  const riskPeriods = buildRiskPeriods(daysSinceStart);
  const currentSurvival = survivalCurve.find((s) => s.day >= daysSinceStart)?.probability ?? 60;

  log.info({ userId, habit: habit.name, survival: currentSurvival }, '📊 Habit survival analysis');

  return formatHabitSurvivalReport(
    habit,
    daysSinceStart,
    completionRate,
    { survivalCurve, riskPeriods },
    currentSurvival
  );
}
