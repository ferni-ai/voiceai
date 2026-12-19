/**
 * Peak Performance Mapper handler for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { DecisionRecord, PeakPerformanceProfile } from '../types.js';
import {
  getUserIdFromContext,
  loadDecisions,
  loadEnergyData,
  loadPerformanceProfile,
  savePerformanceProfile,
  type EnergyData,
} from '../firestore-persistence.js';
import { computeHourlyEnergyAverages } from './energy.js';
import { SECTION_DIVIDER, toolFailure, type AnalyticsToolResult } from './stats.js';

const log = getLogger();

function rankDecisionHours(decisions: readonly DecisionRecord[]): number[] {
  const byHour = new Map<number, { total: number; satisfaction: number }>();
  for (const d of decisions) {
    if (d.outcome === undefined) continue;
    const hour = d.context.timeOfDay;
    const prev = byHour.get(hour) ?? { total: 0, satisfaction: 0 };
    byHour.set(hour, {
      total: prev.total + 1,
      satisfaction: prev.satisfaction + (d.outcome.satisfaction ?? 5),
    });
  }
  return [...byHour.entries()]
    .filter(([, d]) => d.total >= 2)
    .map(([hour, d]) => ({ hour, avg: d.satisfaction / d.total }))
    .sort((a, b) => b.avg - a.avg)
    .map((h) => h.hour);
}

function formatPeakPerformanceMap(input: {
  peakHours: readonly number[];
  lowHours: readonly number[];
  bestDecisionHours: readonly number[];
  decisionHoursCount: number;
  outcomesCount: number;
}): string {
  const { peakHours, lowHours, bestDecisionHours, decisionHoursCount, outcomesCount } = input;
  const topPeak = peakHours.at(0) ?? 9;

  return [
    '🏆 **YOUR PEAK PERFORMANCE MAP**',
    '',
    SECTION_DIVIDER,
    '🎨 **CREATIVE WORK**',
    SECTION_DIVIDER,
    `Best hours: ${peakHours.map((h) => `${String(h)}:00`).join(', ')}`,
    'These are your HIGH ENERGY windows.',
    '→ Writing, brainstorming, design, strategy',
    '',
    SECTION_DIVIDER,
    '🔢 **ANALYTICAL WORK**',
    SECTION_DIVIDER,
    `Best hours: ${peakHours
      .slice(0, 2)
      .map((h) => `${String(h)}:00`)
      .join(', ')}`,
    'Requires peak cognitive function.',
    '→ Financial analysis, complex problems, coding',
    '',
    SECTION_DIVIDER,
    '⚖️ **DECISION MAKING**',
    SECTION_DIVIDER,
    `Best hours: ${bestDecisionHours.map((h) => `${String(h)}:00`).join(', ')}`,
    decisionHoursCount > 0
      ? `Based on ${String(outcomesCount)} of your past decisions`
      : 'Based on energy patterns (need more decision data)',
    '→ Important choices, negotiations, planning',
    '',
    SECTION_DIVIDER,
    '📧 **COMMUNICATION**',
    SECTION_DIVIDER,
    `Best hours: ${peakHours
      .slice(0, 2)
      .map((h) => `${String(h)}:00`)
      .join(', ')}`,
    "When you're energized, you communicate better.",
    '→ Difficult conversations, presentations, networking',
    '',
    SECTION_DIVIDER,
    '⚠️ **AVOID THESE HOURS FOR IMPORTANT WORK**',
    SECTION_DIVIDER,
    lowHours.map((h) => `${String(h)}:00`).join(', '),
    'Save routine/admin tasks for these windows.',
    '',
    SECTION_DIVIDER,
    "💡 **PETER'S RECOMMENDATION**",
    SECTION_DIVIDER,
    '',
    `Block ${String(topPeak)}:00-${String(topPeak + 2)}:00 for your most important work.`,
    'This is YOUR data, not generic advice.',
    "Respect your biology - it's consistent.",
  ].join('\n');
}

export async function executeAnalyzePeakPerformance(ctx: unknown): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let energy: EnergyData[];
  let decisions: DecisionRecord[];
  try {
    energy = await loadEnergyData(userId);
    decisions = await loadDecisions(userId);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to load data for peak performance analysis');
    return toolFailure('Had trouble loading your data. Try again?');
  }

  if (energy.length < 20 && decisions.length < 10) {
    return [
      '📊 **Building Your Peak Performance Profile**',
      '',
      'Need more data to map your peaks:',
      `• Energy readings: ${String(energy.length)}/20 minimum`,
      `• Decision outcomes: ${String(decisions.length)}/10 minimum`,
      '',
      '**Track these to build your profile:**',
      '1. Energy levels throughout the day',
      '2. When you make decisions and their outcomes',
      '3. When you do your best creative/analytical work',
      '',
      "Once I have enough data, I'll know YOUR optimal times for everything.",
    ].join('\n');
  }

  const hourlySorted = [...computeHourlyEnergyAverages(energy).entries()]
    .map(([hour, avg]) => ({ hour, avg }))
    .sort((a, b) => b.avg - a.avg);
  const peakHours = hourlySorted.slice(0, 3).map((h) => h.hour);
  const lowHours = hourlySorted.slice(-3).map((h) => h.hour);
  const decisionHours = rankDecisionHours(decisions);
  const bestDecisionHours =
    decisionHours.length > 0 ? decisionHours.slice(0, 2) : peakHours.slice(0, 2);

  const profile: PeakPerformanceProfile = {
    userId,
    creativeWork: { bestHours: peakHours, bestDays: [], optimalConditions: [] },
    analyticalWork: { bestHours: peakHours.slice(0, 2), bestDays: [], optimalConditions: [] },
    decisionMaking: { bestHours: bestDecisionHours, bestDays: [], avoidConditions: [] },
    communication: { bestHours: peakHours.slice(0, 2), bestDays: [] },
    dataPoints: energy.length + decisions.length,
    confidence: Math.min(1, (energy.length + decisions.length) / 50),
  };

  try {
    const existing = await loadPerformanceProfile(userId);
    if (existing === null || existing.dataPoints < profile.dataPoints) {
      await savePerformanceProfile(userId, profile);
    }
  } catch {
    // Best-effort profile persistence; analysis output still succeeds
  }

  log.info({ userId, dataPoints: profile.dataPoints }, '🏆 Peak performance profile generated');

  return formatPeakPerformanceMap({
    peakHours,
    lowHours,
    bestDecisionHours,
    decisionHoursCount: decisionHours.length,
    outcomesCount: decisions.filter((d) => d.outcome !== undefined).length,
  });
}
