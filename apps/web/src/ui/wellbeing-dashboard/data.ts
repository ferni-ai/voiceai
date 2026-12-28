/**
 * Wellbeing Dashboard Data Fetching & Transformation
 *
 * @module wellbeing-dashboard/data
 */

import { t } from '../../i18n/index.js';
import { apiFetch } from '../../utils/api-helpers.js';
import { createLogger } from '../../utils/logger.js';
import {
  hasWellbeingData,
  type ApiDashboardResponse,
  type ApiDashboardWithData,
  type ApiTrendsResponse,
} from '../wellbeing-api.js';
import { quietFieldKeys, type DimensionCard } from '../wellbeing-cards.js';
import { ICONS } from './icons.js';
import {
  DIMENSION_NAME_KEYS,
  type Achievement,
  type DashboardData,
  type MoodCalendarEntry,
  type Prediction,
} from './types.js';

const log = createLogger('WellbeingDashboard');

/** Color mapping for dimensions */
const DIMENSION_COLORS: Record<string, string> = {
  mood: 'var(--color-ferni)',
  energy: 'var(--color-jack)',
  anxiety: 'var(--color-maya)',
  connection: 'var(--color-peter)',
  purpose: 'var(--color-nayan)',
  sleep: 'var(--color-alex)',
};

/** For anxiety a rise is the worse way; for every other dimension a fall is. */
const worsening = (dimension: string, trend: 'up' | 'stable' | 'down'): boolean =>
  trend === (dimension === 'anxiety' ? 'up' : 'down');

/**
 * The card's line, from its score and its arrow. Anxiety's score is how anxious
 * (high = tense), as the server sends it. Never the best-level line next to an
 * arrow going the wrong way ("Feeling calm" beside anxiety rising).
 */
export function getDimensionInsight(
  dimension: string,
  score: number,
  trend: 'up' | 'stable' | 'down'
): string {
  const insights: Record<string, Record<string, string>> = {
    mood: {
      high: 'wellbeing.insightMoodHigh',
      medium: 'wellbeing.insightMoodMedium',
      low: 'wellbeing.insightMoodLow',
    },
    energy: {
      high: 'wellbeing.insightEnergyHigh',
      medium: 'wellbeing.insightEnergyMedium',
      low: 'wellbeing.insightEnergyLow',
    },
    anxiety: {
      high: 'wellbeing.insightAnxietyHigh',
      medium: 'wellbeing.insightAnxietyMedium',
      low: 'wellbeing.insightAnxietyLow',
    },
    connection: {
      high: 'wellbeing.insightConnectionHigh',
      medium: 'wellbeing.insightConnectionMedium',
      low: 'wellbeing.insightConnectionLow',
    },
    purpose: {
      high: 'wellbeing.insightPurposeHigh',
      medium: 'wellbeing.insightPurposeMedium',
      low: 'wellbeing.insightPurposeLow',
    },
    sleep: {
      high: 'wellbeing.insightSleepHigh',
      medium: 'wellbeing.insightSleepMedium',
      low: 'wellbeing.insightSleepLow',
    },
  };

  const level = score >= 0.7 ? 'high' : score >= 0.4 ? 'medium' : 'low';
  const best = dimension === 'anxiety' ? 'low' : 'high';
  const effectiveLevel = level === best && worsening(dimension, trend) ? 'medium' : level;

  return t(insights[dimension]?.[effectiveLevel] ?? 'wellbeing.insightDefault');
}

function buildDimensionCards(
  currentState: ApiDashboardWithData['currentState'],
  trends: ApiDashboardWithData['trends'],
  trendsData: ApiTrendsResponse | null
): DimensionCard[] {
  // Only dimensions the user actually talked about get a card
  const measured = [
    { dimension: 'mood', displayNameKey: 'wellbeing.mood', currentScore: currentState.mood },
    { dimension: 'energy', displayNameKey: 'wellbeing.energy', currentScore: currentState.energy },
    { dimension: 'anxiety', displayNameKey: 'wellbeing.anxiety', currentScore: currentState.anxiety },
    { dimension: 'connection', displayNameKey: 'wellbeing.connection', currentScore: currentState.connection },
    { dimension: 'purpose', displayNameKey: 'wellbeing.purpose', currentScore: currentState.purpose },
    { dimension: 'sleep', displayNameKey: 'wellbeing.sleep', currentScore: currentState.sleep },
  ].filter((dim): dim is typeof dim & { currentScore: number } => dim.currentScore !== null);

  const fields = currentState.fields;
  return measured.map((dim) => {
    const sparkline = trendsData
      ? trendsData.dataPoints
          .map((dp) => dp[dim.dimension as keyof typeof dp] as number | null)
          .filter((v): v is number => v !== null)
      : null;

    // The server's per-field estimate, when it sends one: its direction, or none yet
    const field = fields?.[dim.dimension as keyof typeof fields];
    if (fields) {
      const dir = field?.direction ?? null;
      const trend =
        dir === 'rising' ? 'up' : dir === 'falling' ? 'down' : dir === 'steady' ? 'stable' : null;
      return {
        ...dim,
        trend,
        sparkline,
        asOf: field?.asOf,
        observations: field?.observations,
        insight: getDimensionInsight(dim.dimension, dim.currentScore, trend ?? 'stable'),
        color: DIMENSION_COLORS[dim.dimension] ?? 'var(--color-text-secondary)',
      };
    }

    // Determine trend for this dimension
    const isTrending = trends.changedDimensions.includes(dim.dimension);
    let trend: 'up' | 'stable' | 'down' = 'stable';
    if (isTrending) {
      // For anxiety, "improving" means going down
      if (dim.dimension === 'anxiety') {
        trend =
          trends.direction === 'improving'
            ? 'down'
            : trends.direction === 'declining'
              ? 'up'
              : 'stable';
      } else {
        trend =
          trends.direction === 'improving'
            ? 'up'
            : trends.direction === 'declining'
              ? 'down'
              : 'stable';
      }
    }

    return {
      ...dim,
      trend,
      sparkline,
      insight: getDimensionInsight(dim.dimension, dim.currentScore, trend),
      color: DIMENSION_COLORS[dim.dimension] ?? 'var(--color-text-secondary)',
    };
  });
}

/** Transform API response into UI expected format */
function transformApiResponse(
  dashboardData: ApiDashboardWithData,
  trendsData: ApiTrendsResponse | null
): DashboardData {
  const { currentState, trends, insights } = dashboardData;

  // Overall score averages only the dimensions actually measured.
  // Invert anxiety for the calculation (lower anxiety = better)
  const dimensionScores = [
    currentState.mood,
    currentState.energy,
    currentState.anxiety === null ? null : 1 - currentState.anxiety,
    currentState.connection,
    currentState.purpose,
    currentState.sleep,
  ].filter((v): v is number => v !== null);
  const overallScore = dimensionScores.length
    ? Math.round((dimensionScores.reduce((a, b) => a + b, 0) / dimensionScores.length) * 100)
    : 0;

  const dimensions = buildDimensionCards(currentState, trends, trendsData);

  // Build calendar from trends data points
  const calendar: MoodCalendarEntry[] =
    trendsData?.dataPoints
      .filter((dp) => dp.mood !== null)
      .map((dp) => ({
        date: dp.date,
        score: dp.mood || 0.5,
      })) ?? [];

  // An achievement chip is the dimension's translated name ("Anxiety", not the
  // raw key "anxiety"), with the server's words as its tooltip. None for a
  // dimension whose arrow is going the wrong way. They were also listed again
  // under "Helping you".
  const achievements: Achievement[] = insights
    .filter(
      (i) =>
        i.type === 'celebration' &&
        !dimensions.some(
          (d) => d.dimension === i.dimension && d.trend !== null && worsening(d.dimension, d.trend)
        )
    )
    .map((i, idx) => ({
      id: `achievement-${idx}`,
      title: i.dimension ? t(DIMENSION_NAME_KEYS[i.dimension] ?? i.dimension) : t('wellbeing.milestone'),
      description: i.message,
      earnedAt: currentState.lastUpdated,
      icon: i.dimension === 'mood' ? ICONS.smile : i.dimension === 'anxiety' ? ICONS.calm : ICONS.star,
    }));

  // Build prediction from insights
  const riskFactors = insights
    .filter(
      (i) =>
        i.type === 'pattern' || (i.type === 'suggestion' && i.message.toLowerCase().includes('low'))
    )
    .map((i) => i.message);

  const prediction: Prediction | null =
    riskFactors.length > 0 || achievements.length > 0
      ? {
          nextWeekForecast: t(
            trends.direction === 'improving'
              ? 'wellbeing.forecastImproving'
              : trends.direction === 'declining'
                ? 'wellbeing.forecastDeclining'
                : 'wellbeing.forecastStable'
          ),
          riskFactors,
        }
      : null;

  return {
    overall: {
      overallScore,
      trend: trends.direction,
    },
    dimensions,
    calendar,
    achievements,
    prediction,
    lastUpdated: currentState.lastUpdated,
    quiet: quietFieldKeys(currentState.fields),
  };
}

export async function fetchDashboardData(): Promise<DashboardData | null> {
  try {
    const userId = localStorage.getItem('ferni_user_id');
    // apiFetch adds the Firebase auth headers and rejects on timeout, so the spinner always ends
    const [dashboardResponse, trendsResponse] = await Promise.all([
      apiFetch(`/api/wellbeing/dashboard${userId ? `?userId=${userId}` : ''}`),
      apiFetch(`/api/wellbeing/trends?period=month${userId ? `&userId=${userId}` : ''}`),
    ]);

    if (!dashboardResponse.ok) {
      // A failed load is an error, not "no data yet"
      throw new Error(`Wellbeing dashboard returned ${dashboardResponse.status}`);
    }

    const dashboardData = (await dashboardResponse.json()) as ApiDashboardResponse;
    const trendsData = trendsResponse.ok
      ? ((await trendsResponse.json()) as ApiTrendsResponse)
      : null;
    if (!trendsData) log.warn(`Wellbeing trends returned ${trendsResponse.status}`);

    if (!hasWellbeingData(dashboardData)) {
      // Return null to show empty state for new users
      log.debug('No meaningful wellbeing data yet');
      return null;
    }

    // Transform API response to UI format
    return transformApiResponse(dashboardData, trendsData);
  } catch (error) {
    log.warn('Failed to fetch wellbeing data:', error);
    throw error;
  }
}
