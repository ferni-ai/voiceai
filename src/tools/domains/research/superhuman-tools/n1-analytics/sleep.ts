/**
 * Sleep-Behavior Correlation Engine execution handlers for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { DecisionRecord, SleepBehaviorCorrelation } from '../types.js';
import {
  getUserIdFromContext,
  loadDecisions,
  loadSleepData,
  saveSleepData,
  type SleepData,
} from '../firestore-persistence.js';
import {
  SECTION_DIVIDER,
  calculateCorrelation,
  toolFailure,
  type AnalyticsToolResult,
} from './stats.js';

const log = getLogger();

function findOptimalSleepHours(recentSleep: readonly SleepData[], fallback: number): number {
  const withQuality = recentSleep.filter((s) => s.quality > 0);
  if (withQuality.length < 7) return fallback;

  const byHours = new Map<number, number[]>();
  for (const s of withQuality) {
    const rounded = Math.round(s.hours);
    const list = byHours.get(rounded) ?? [];
    list.push(s.quality);
    byHours.set(rounded, list);
  }

  let bestQuality = 0;
  let optimal = fallback;
  for (const [hours, qualities] of byHours.entries()) {
    if (qualities.length < 2) continue;
    const avg = qualities.reduce((a, b) => a + b, 0) / qualities.length;
    if (avg > bestQuality) {
      bestQuality = avg;
      optimal = hours;
    }
  }
  return optimal;
}

function summarizeDecisionCorrelation(decisions: readonly DecisionRecord[]): string {
  const decisionsWithSleep = decisions.filter(
    (d) =>
      d.context.sleepHours !== undefined &&
      d.context.sleepHours > 0 &&
      d.outcome !== undefined &&
      d.outcome.satisfaction !== undefined
  );
  if (decisionsWithSleep.length < 5) return 'insufficient data';

  const sleep = decisionsWithSleep.map((d) => d.context.sleepHours ?? 0);
  const satisfaction = decisionsWithSleep.map((d) => d.outcome?.satisfaction ?? 0);
  const corr = calculateCorrelation(sleep, satisfaction);
  if (corr > 0.3) {
    return `Strong positive (${(corr * 100).toFixed(0)}%) - more sleep = better decisions`;
  }
  if (corr < -0.3) {
    return `Negative (${(corr * 100).toFixed(0)}%) - unusual pattern`;
  }
  return `Weak (${(corr * 100).toFixed(0)}%) - sleep doesn't strongly affect your decisions`;
}

export async function executeRecordSleepData(
  params: { hoursSlept: number; quality?: number },
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const sleepEntry: SleepData = {
    date: new Date(),
    hours: params.hoursSlept,
    quality: params.quality ?? 5,
  };

  try {
    await saveSleepData(userId, sleepEntry);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to save sleep data');
    return toolFailure('Had trouble saving your sleep data. Try again?');
  }

  let userSleep: SleepData[];
  try {
    userSleep = await loadSleepData(userId);
  } catch {
    userSleep = [sleepEntry];
  }

  const avgSleep =
    userSleep.length > 0
      ? userSleep.slice(-30).reduce((sum, s) => sum + s.hours, 0) / Math.min(userSleep.length, 30)
      : params.hoursSlept;

  const comparison =
    params.hoursSlept > avgSleep + 1
      ? 'above your average'
      : params.hoursSlept < avgSleep - 1
        ? 'below your average'
        : 'around your average';

  return [
    `😴 Sleep logged: ${String(params.hoursSlept)} hours`,
    params.quality !== undefined && params.quality > 0
      ? `Quality: ${String(params.quality)}/10`
      : '',
    '',
    `This is ${comparison} (${avgSleep.toFixed(1)} hrs).`,
    '',
    userSleep.length >= 14
      ? `I have ${String(userSleep.length)} nights of data. Ready to analyze correlations!`
      : `${String(14 - userSleep.length)} more nights until correlation analysis.`,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatSleepReport(input: {
  totalNights: number;
  avgSleep: number;
  optimalSleep: number;
  belowThreshold: number;
  aboveThreshold: number;
  decisionCorrelation: string;
}): string {
  const {
    totalNights,
    avgSleep,
    optimalSleep,
    belowThreshold,
    aboveThreshold,
    decisionCorrelation,
  } = input;
  return [
    '😴 **YOUR SLEEP-LIFE CORRELATION ANALYSIS**',
    `Based on ${String(totalNights)} nights of data`,
    '',
    SECTION_DIVIDER,
    '📊 **YOUR SLEEP PROFILE**',
    SECTION_DIVIDER,
    `• Average sleep: ${avgSleep.toFixed(1)} hours`,
    `• Optimal for YOU: ~${String(optimalSleep)} hours`,
    `• Below optimal: ${String(belowThreshold)} of last 30 nights`,
    `• Above optimal: ${String(aboveThreshold)} of last 30 nights`,
    '',
    SECTION_DIVIDER,
    '🔗 **CORRELATIONS FOUND**',
    SECTION_DIVIDER,
    '',
    '**Sleep → Decision Quality:**',
    decisionCorrelation,
    '',
    SECTION_DIVIDER,
    '💡 **INSIGHTS**',
    SECTION_DIVIDER,
    '',
    optimalSleep > avgSleep
      ? `• You're averaging ${(optimalSleep - avgSleep).toFixed(1)} hours LESS than your optimal`
      : optimalSleep < avgSleep
        ? `• You might be oversleeping - ${avgSleep.toFixed(1)} hrs vs ${String(optimalSleep)} optimal`
        : "• You're hitting your optimal sleep target!",
    '',
    belowThreshold > 10
      ? `• ⚠️ Sleep debt is accumulating - ${String(belowThreshold)} underslept nights`
      : '',
    '',
    "**Peter's Take:**",
    `This is YOUR data. Your ${String(optimalSleep)}-hour optimal is unique to you.`,
    'Protect this number - everything else cascades from sleep.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeAnalyzeSleepCorrelations(ctx: unknown): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let sleepData: SleepData[];
  let decisions: DecisionRecord[];
  try {
    sleepData = await loadSleepData(userId);
    decisions = await loadDecisions(userId);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to load data for sleep correlations');
    return toolFailure('Had trouble loading your data. Try again?');
  }

  if (sleepData.length < 14) {
    return [
      '📊 Need more sleep data',
      '',
      `You have ${String(sleepData.length)} nights recorded.`,
      'I need at least 14 nights to find meaningful correlations.',
      '',
      "**What I'll analyze once you have enough data:**",
      '• Sleep vs. spending impulses',
      '• Sleep vs. decision quality',
      '• Sleep vs. productivity',
      '• Sleep vs. mood patterns',
      '• Your optimal sleep threshold',
    ].join('\n');
  }

  const recentSleep = sleepData.slice(-30);
  const avgSleep = recentSleep.reduce((sum, s) => sum + s.hours, 0) / recentSleep.length;
  const optimalSleep = findOptimalSleepHours(recentSleep, avgSleep);
  const decisionCorrelation = summarizeDecisionCorrelation(decisions);
  const belowThreshold = recentSleep.filter((s) => s.hours < optimalSleep - 1).length;
  const aboveThreshold = recentSleep.filter((s) => s.hours > optimalSleep + 1).length;

  const profile: Pick<SleepBehaviorCorrelation, 'userId' | 'period' | 'optimalSleepHours'> = {
    userId,
    period: 'month',
    optimalSleepHours: optimalSleep,
  };
  log.info(
    { userId: profile.userId, dataPoints: sleepData.length },
    '😴 Sleep correlation analysis'
  );

  return formatSleepReport({
    totalNights: sleepData.length,
    avgSleep,
    optimalSleep,
    belowThreshold,
    aboveThreshold,
    decisionCorrelation,
  });
}
