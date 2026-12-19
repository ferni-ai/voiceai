/**
 * Energy State Predictor handlers for N=1 Personal Analytics.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { EnergyPrediction } from '../types.js';
import {
  getUserIdFromContext,
  loadEnergyData,
  loadSleepData,
  saveEnergyData,
  type EnergyData,
  type SleepData,
} from '../firestore-persistence.js';
import { SECTION_DIVIDER, toolFailure, type AnalyticsToolResult } from './stats.js';

const log = getLogger();

const CALENDAR_LOAD_MODIFIERS: Record<string, number> = {
  light: 0.5,
  moderate: 0,
  heavy: -0.5,
  overloaded: -1,
};

export function computeHourlyEnergyAverages(entries: readonly EnergyData[]): Map<number, number> {
  const byHour = new Map<number, number[]>();
  for (const e of entries) {
    const list = byHour.get(e.hour) ?? [];
    list.push(e.level);
    byHour.set(e.hour, list);
  }
  const avgMap = new Map<number, number>();
  for (const [hour, levels] of byHour.entries()) {
    avgMap.set(hour, levels.reduce((a, b) => a + b, 0) / levels.length);
  }
  return avgMap;
}

function findEnergyExtremes(
  hourlyAvg: Map<number, number>,
  hours: readonly number[]
): {
  peakHour: number;
  valleyHour: number;
  peakLevel: number;
  valleyLevel: number;
} {
  let peakHour = hours.at(0) ?? 9;
  let valleyHour = hours.at(0) ?? 15;
  let peakLevel = 0;
  let valleyLevel = 10;

  for (const hour of hours) {
    const level = hourlyAvg.get(hour) ?? 5;
    if (level > peakLevel) {
      peakLevel = level;
      peakHour = hour;
    }
    if (level < valleyLevel) {
      valleyLevel = level;
      valleyHour = hour;
    }
  }
  return { peakHour, valleyHour, peakLevel, valleyLevel };
}

async function computeSleepModifier(userId: string, sleepLastNight?: number): Promise<number> {
  if (sleepLastNight === undefined || sleepLastNight <= 0) return 0;
  let sleepData: SleepData[] = [];
  try {
    sleepData = await loadSleepData(userId);
  } catch {
    // Use default baseline if sleep data is unavailable
  }
  const avgSleep =
    sleepData.length > 0 ? sleepData.reduce((sum, s) => sum + s.hours, 0) / sleepData.length : 7;
  return (sleepLastNight - avgSleep) * 0.3;
}

function formatEnergyForecast(input: {
  readingCount: number;
  sleepLastNight?: number;
  calendarLoad?: string;
  sleepModifier: number;
  calendarModifier: number;
  predictions: ReadonlyArray<{ hour: number; predicted: number }>;
  peakHour: number;
  valleyHour: number;
  peakLevel: number;
  valleyLevel: number;
}): string {
  const {
    readingCount,
    sleepLastNight,
    calendarLoad,
    sleepModifier,
    calendarModifier,
    predictions,
    peakHour,
    valleyHour,
    peakLevel,
    valleyLevel,
  } = input;

  return [
    '🔮 **YOUR ENERGY FORECAST FOR TODAY**',
    '',
    `Based on ${String(readingCount)} historical readings`,
    sleepLastNight !== undefined && sleepLastNight > 0
      ? `Sleep modifier: ${sleepModifier > 0 ? '+' : ''}${sleepModifier.toFixed(1)}`
      : '',
    calendarLoad !== undefined
      ? `Calendar modifier: ${calendarModifier > 0 ? '+' : ''}${calendarModifier.toFixed(1)}`
      : '',
    '',
    SECTION_DIVIDER,
    '📈 **HOURLY PREDICTIONS**',
    SECTION_DIVIDER,
    ...predictions.map((p) => {
      const filled = Math.round(p.predicted);
      const bar = '█'.repeat(filled);
      const empty = '░'.repeat(10 - filled);
      return `${String(p.hour).padStart(2, '0')}:00  ${bar}${empty} ${String(p.predicted)}/10`;
    }),
    '',
    SECTION_DIVIDER,
    '🎯 **KEY TIMES**',
    SECTION_DIVIDER,
    '',
    `🟢 **Peak Energy:** ${String(peakHour)}:00 (${peakLevel.toFixed(1)}/10)`,
    '   → Schedule important/creative work here',
    '',
    `🔴 **Energy Valley:** ${String(valleyHour)}:00 (${valleyLevel.toFixed(1)}/10)`,
    '   → Avoid big decisions, do routine tasks',
    '',
    SECTION_DIVIDER,
    "💡 **TODAY'S STRATEGY**",
    SECTION_DIVIDER,
    '',
    `• Deep work window: ${String(peakHour - 1)}:00 - ${String(peakHour + 1)}:00`,
    `• Admin/routine: ${String(valleyHour)}:00`,
    `• Important meetings: Before ${String(valleyHour)}:00`,
    '',
    "**Peter's Take:** Your energy is predictable!",
    'Work WITH your patterns, not against them.',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeRecordEnergyLevel(
  params: { level: number; notes?: string },
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const now = new Date();
  const energyEntry: EnergyData = { date: now, hour: now.getHours(), level: params.level };

  try {
    await saveEnergyData(userId, energyEntry);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to save energy data');
    return toolFailure('Had trouble saving your energy data. Try again?');
  }

  let userEnergy: EnergyData[];
  try {
    userEnergy = await loadEnergyData(userId);
  } catch {
    userEnergy = [energyEntry];
  }

  const sameHourData = userEnergy.filter((e) => e.hour === now.getHours());
  const avgAtThisHour =
    sameHourData.length > 1
      ? sameHourData.reduce((sum, e) => sum + e.level, 0) / sameHourData.length
      : null;

  return [
    `⚡ Energy logged: ${String(params.level)}/10 at ${String(now.getHours())}:00`,
    params.notes !== undefined && params.notes !== '' ? `Notes: ${params.notes}` : '',
    '',
    avgAtThisHour !== null
      ? `Your average at this hour: ${avgAtThisHour.toFixed(1)}/10`
      : 'Building your energy profile...',
    '',
    userEnergy.length >= 50
      ? 'Ready for energy prediction analysis!'
      : `${String(50 - userEnergy.length)} more readings until prediction model ready.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executePredictEnergy(
  params: { sleepLastNight?: number; calendarLoad?: string },
  ctx: unknown
): Promise<AnalyticsToolResult> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  let userEnergy: EnergyData[];
  try {
    userEnergy = await loadEnergyData(userId);
  } catch (err) {
    log.error({ error: String(err) }, 'Failed to load energy data');
    return toolFailure('Had trouble loading your energy data. Try again?');
  }

  if (userEnergy.length < 30) {
    return [
      '📊 Building your energy prediction model',
      '',
      `You have ${String(userEnergy.length)} energy readings.`,
      'I need at least 30 to make accurate predictions.',
      '',
      '**Track your energy throughout the day:**',
      '• Morning (8-10am)',
      '• Mid-day (12-2pm)',
      '• Afternoon (3-5pm)',
      '• Evening (7-9pm)',
      '',
      "Once I have your patterns, I'll predict your day before it happens!",
    ].join('\n');
  }

  const hourlyAvg = computeHourlyEnergyAverages(userEnergy);
  const hours = [...hourlyAvg.keys()].sort((a, b) => a - b);
  const extremes = findEnergyExtremes(hourlyAvg, hours);
  const sleepModifier = await computeSleepModifier(userId, params.sleepLastNight);
  const calendarModifier =
    params.calendarLoad !== undefined ? (CALENDAR_LOAD_MODIFIERS[params.calendarLoad] ?? 0) : 0;

  const predictions = hours.map((hour) => {
    const base = hourlyAvg.get(hour) ?? 5;
    const predicted = Math.max(1, Math.min(10, base + sleepModifier + calendarModifier));
    return { hour, predicted: Math.round(predicted * 10) / 10 };
  });

  const forecastSummary: Pick<EnergyPrediction, 'peakHours' | 'lowHours'> = {
    peakHours: [{ start: extremes.peakHour, end: extremes.peakHour + 1 }],
    lowHours: [{ start: extremes.valleyHour, end: extremes.valleyHour + 1 }],
  };

  log.info(
    { userId, dataPoints: userEnergy.length, peakHours: forecastSummary.peakHours },
    '🔮 Energy prediction generated'
  );

  return formatEnergyForecast({
    readingCount: userEnergy.length,
    sleepLastNight: params.sleepLastNight,
    calendarLoad: params.calendarLoad,
    sleepModifier,
    calendarModifier,
    predictions,
    ...extremes,
  });
}
