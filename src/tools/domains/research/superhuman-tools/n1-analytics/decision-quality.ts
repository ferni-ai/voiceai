/**
 * Decision Quality Pattern Analysis handler for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { DecisionQualityAnalysis, DecisionRecord } from '../types.js';
import { getUserIdFromContext, loadDecisions } from '../firestore-persistence.js';
import {
  SECTION_DIVIDER,
  calculateCorrelation,
  getDayName,
  toolFailure,
  type AnalyticsToolResult,
} from './stats.js';

const log = getLogger();

interface BucketStats {
  total: number;
  satisfaction: number;
  reversals: number;
}

interface Extremes {
  bestKey: number;
  worstKey: number;
  bestQuality: number;
  worstQuality: number;
}

function addBucketSample(
  map: Map<number, BucketStats>,
  key: number,
  satisfaction: number,
  reversals: number
): void {
  const prev = map.get(key) ?? { total: 0, satisfaction: 0, reversals: 0 };
  map.set(key, {
    total: prev.total + 1,
    satisfaction: prev.satisfaction + satisfaction,
    reversals: prev.reversals + reversals,
  });
}

function pickBestAndWorst(
  buckets: Map<number, BucketStats>,
  defaultBest: number,
  defaultWorst: number
): Extremes {
  let bestKey = defaultBest;
  let worstKey = defaultWorst;
  let bestQuality = 0;
  let worstQuality = 10;

  for (const [key, data] of buckets.entries()) {
    if (data.total < 2) continue;
    const avgSat = data.satisfaction / data.total;
    if (avgSat > bestQuality) {
      bestQuality = avgSat;
      bestKey = key;
    }
    if (avgSat < worstQuality) {
      worstQuality = avgSat;
      worstKey = key;
    }
  }
  return { bestKey, worstKey, bestQuality, worstQuality };
}

function buildSleepInsight(filtered: readonly DecisionRecord[]): string {
  const withSleep = filtered.filter(
    (d) =>
      d.context.sleepHours !== undefined &&
      d.context.sleepHours > 0 &&
      d.outcome?.satisfaction !== undefined &&
      d.outcome.satisfaction > 0
  );
  if (withSleep.length < 5) return '';
  const sleepHours = withSleep.map((d) => d.context.sleepHours ?? 0);
  const satisfaction = withSleep.map((d) => d.outcome?.satisfaction ?? 0);
  const correlation = calculateCorrelation(sleepHours, satisfaction);
  if (Math.abs(correlation) <= 0.3) return '';
  return correlation > 0
    ? `💡 More sleep = better decisions (correlation: ${(correlation * 100).toFixed(0)}%)`
    : '⚠️ Interestingly, you seem to decide better when tired';
}

function buildInsufficientMessage(count: number): string {
  return [
    '📊 Need more data for pattern analysis',
    '',
    `You have ${String(count)} decisions with recorded outcomes.`,
    'I need at least 5 to find meaningful patterns.',
    '',
    '**To build your decision quality profile:**',
    '1. Record decisions as you make them',
    '2. Come back after a few days to record outcomes',
    '3. Once you have 10+ decisions, I can find YOUR patterns',
    '',
    "**What I'll eventually tell you:**",
    '• Best time of day for decisions',
    '• Best day of week',
    '• How sleep affects your decisions',
    '• How stress affects your decisions',
    '• Your reversal rate by domain',
  ].join('\n');
}

function formatQualityReport(input: {
  count: number;
  reversalRate: number;
  avgSatisfaction: number;
  hours: Extremes;
  days: Extremes;
  sleepInsight: string;
}): string {
  const { count, reversalRate, avgSatisfaction, hours, days, sleepInsight } = input;
  const hasSleep = sleepInsight !== '';
  return [
    '🧠 **YOUR DECISION QUALITY ANALYSIS**',
    `Based on ${String(count)} decisions with outcomes`,
    '',
    SECTION_DIVIDER,
    '📊 **OVERALL METRICS**',
    SECTION_DIVIDER,
    `• Reversal Rate: ${reversalRate.toFixed(1)}%`,
    `• Average Satisfaction: ${avgSatisfaction.toFixed(1)}/10`,
    '',
    SECTION_DIVIDER,
    '⏰ **TIMING PATTERNS**',
    SECTION_DIVIDER,
    '',
    `🟢 **Best Time:** ${String(hours.bestKey)}:00 (avg satisfaction: ${hours.bestQuality.toFixed(1)}/10)`,
    `🔴 **Worst Time:** ${String(hours.worstKey)}:00 (avg satisfaction: ${hours.worstQuality.toFixed(1)}/10)`,
    '',
    `🟢 **Best Day:** ${getDayName(days.bestKey)} (avg: ${days.bestQuality.toFixed(1)}/10)`,
    `🔴 **Worst Day:** ${getDayName(days.worstKey)} (avg: ${days.worstQuality.toFixed(1)}/10)`,
    '',
    hasSleep ? SECTION_DIVIDER : '',
    hasSleep ? '😴 **SLEEP IMPACT**' : '',
    hasSleep ? SECTION_DIVIDER : '',
    sleepInsight,
    '',
    SECTION_DIVIDER,
    '💡 **RECOMMENDATIONS**',
    SECTION_DIVIDER,
    `• Schedule important decisions around ${String(hours.bestKey)}:00`,
    `• Avoid big decisions after ${String(hours.worstKey)}:00 if possible`,
    `• ${getDayName(days.bestKey)}s are your power days for decisions`,
    hours.bestQuality - hours.worstQuality > 2
      ? '• TIME OF DAY matters a lot for you - respect this pattern!'
      : '',
    '',
    "**Peter's Take:** This is data no friend could track for you.",
    'Your patterns are unique. Now you know YOUR optimal conditions.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeAnalyzeDecisionQuality(
  params: { domain: string },
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let userDecisions: DecisionRecord[];
  try {
    userDecisions = await loadDecisions(userId);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to load decisions');
    return toolFailure('Had trouble loading your decisions. Try again?');
  }

  const decisionsWithOutcomes = userDecisions.filter((d) => d.outcome !== undefined);
  if (decisionsWithOutcomes.length < 5) {
    return buildInsufficientMessage(decisionsWithOutcomes.length);
  }

  const filtered =
    params.domain === 'all'
      ? decisionsWithOutcomes
      : decisionsWithOutcomes.filter((d) => d.domain === params.domain);

  const byHour = new Map<number, BucketStats>();
  const byDay = new Map<number, BucketStats>();
  for (const d of filtered) {
    const sat = d.outcome?.satisfaction ?? 0;
    const rev = d.outcome?.wasReversed === true ? 1 : 0;
    addBucketSample(byHour, d.context.timeOfDay, sat, rev);
    addBucketSample(byDay, d.context.dayOfWeek, sat, rev);
  }

  const totalReversals = filtered.filter((d) => d.outcome?.wasReversed === true).length;
  const reversalRate = filtered.length > 0 ? (totalReversals / filtered.length) * 100 : 0;
  const avgSatisfaction =
    filtered.length > 0
      ? filtered.reduce((sum, d) => sum + (d.outcome?.satisfaction ?? 0), 0) / filtered.length
      : 0;

  const analysisSummary: Pick<
    DecisionQualityAnalysis,
    'totalDecisions' | 'reversalRate' | 'satisfactionAverage'
  > = {
    totalDecisions: filtered.length,
    reversalRate,
    satisfactionAverage: avgSatisfaction,
  };

  log.info(
    { userId, decisions: analysisSummary.totalDecisions },
    '🔬 Decision quality analysis complete'
  );

  return formatQualityReport({
    count: analysisSummary.totalDecisions,
    reversalRate: analysisSummary.reversalRate,
    avgSatisfaction: analysisSummary.satisfactionAverage,
    hours: pickBestAndWorst(byHour, 9, 15),
    days: pickBestAndWorst(byDay, 1, 5),
    sleepInsight: buildSleepInsight(filtered),
  });
}
