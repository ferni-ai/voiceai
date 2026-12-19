/**
 * Behavioral Trajectory Modeler execution handler for Predictive Personal Modeling.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { BehavioralTrajectory } from '../types.js';
import { getUserIdFromContext } from '../firestore-persistence.js';
import {
  SECTION_DIVIDER,
  calculateGoalVelocity,
  createBar,
  goalStore,
  habitStore,
} from './store.js';

const log = getLogger();

function buildInterventions(
  trend: BehavioralTrajectory['trendDirection'],
  currentState: number
): string[] {
  if (trend === 'declining') {
    return [
      'Immediate intervention needed - declining trend will compound',
      'Identify the root cause before adding new systems',
    ];
  }
  if (trend === 'stable' && currentState < 50) {
    return [
      'Stability at a low level - need a positive disruption',
      'One keystone change could shift everything',
    ];
  }
  if (trend === 'improving') {
    return ['Momentum is positive - protect what is working', 'Consider raising your targets'];
  }
  return [];
}

function getTrajectoryTake(trend: BehavioralTrajectory['trendDirection']): string {
  if (trend === 'declining') {
    return 'The trajectory is concerning. Small problems compound into big ones. Act now.';
  }
  if (trend === 'improving') {
    return "You're on a good path. The question isn't IF you'll improve, but how fast.";
  }
  return 'Stability can be good or bad. Are you plateaued at a level you want?';
}

function computeDomainState(
  userId: string,
  domain: string
): { currentState: number; trend: BehavioralTrajectory['trendDirection']; dataPoints: number } {
  if (domain === 'goals') {
    const activeGoals = (goalStore.get(userId) ?? []).filter((g) => g.status === 'active');
    if (activeGoals.length === 0) return { currentState: 50, trend: 'stable', dataPoints: 0 };
    const currentState =
      activeGoals.reduce((sum, g) => sum + g.currentProgress, 0) / activeGoals.length;
    const velocities = activeGoals.map((g) => calculateGoalVelocity(g.milestones));
    const avgVelocity = velocities.reduce((a, b) => a + b, 0) / velocities.length;
    const trend: BehavioralTrajectory['trendDirection'] =
      avgVelocity > 0.5 ? 'improving' : avgVelocity < -0.5 ? 'declining' : 'stable';
    const dataPoints = activeGoals.reduce((sum, g) => sum + g.milestones.length, 0);
    return { currentState, trend, dataPoints };
  }

  if (domain === 'habits') {
    const activeHabits = (habitStore.get(userId) ?? []).filter((h) => h.status === 'active');
    if (activeHabits.length === 0) return { currentState: 50, trend: 'stable', dataPoints: 0 };
    const avgStreak = activeHabits.reduce((sum, h) => sum + h.streak, 0) / activeHabits.length;
    const dataPoints = activeHabits.reduce((sum, h) => sum + h.completions.length, 0);
    return { currentState: Math.min(100, avgStreak * 5), trend: 'stable', dataPoints };
  }

  return { currentState: 50, trend: 'stable', dataPoints: 0 };
}

function formatTrajectoryReport(
  trajectory: Pick<
    BehavioralTrajectory,
    'domain' | 'currentState' | 'projections' | 'trendDirection' | 'interventionOpportunities'
  >,
  dataPoints: number
): string {
  const { domain, currentState, projections, trendDirection, interventionOpportunities } =
    trajectory;
  const trendEmoji =
    trendDirection === 'improving' ? '📈' : trendDirection === 'declining' ? '📉' : '➡️';

  return [
    `📈 **BEHAVIORAL TRAJECTORY: ${domain.toUpperCase()}**`,
    '',
    SECTION_DIVIDER,
    '📊 **CURRENT STATE**',
    SECTION_DIVIDER,
    '',
    `Score: ${String(Math.round(currentState))}/100`,
    `Trend: ${trendDirection.toUpperCase()} ${trendEmoji}`,
    `Data points: ${String(dataPoints)}`,
    '',
    SECTION_DIVIDER,
    '🔮 **PROJECTIONS (if current patterns continue)**',
    SECTION_DIVIDER,
    '',
    `📅 **1 Month:**  ${String(Math.round(projections.month1))}/100`,
    `📅 **3 Months:** ${String(Math.round(projections.month3))}/100`,
    `📅 **6 Months:** ${String(Math.round(projections.month6))}/100`,
    `📅 **12 Months:** ${String(Math.round(projections.month12))}/100`,
    '',
    SECTION_DIVIDER,
    '📉 **TRAJECTORY VISUALIZATION**',
    SECTION_DIVIDER,
    '',
    'Now   1mo   3mo   6mo   12mo',
    `${createBar(currentState)} ${createBar(projections.month1)} ${createBar(projections.month3)} ${createBar(projections.month6)} ${createBar(projections.month12)}`,
    '',
    SECTION_DIVIDER,
    '🎯 **INTERVENTION OPPORTUNITIES**',
    SECTION_DIVIDER,
    '',
    ...interventionOpportunities.map((i) => `• ${i}`),
    '',
    SECTION_DIVIDER,
    "💡 **PETER'S TAKE**",
    SECTION_DIVIDER,
    '',
    getTrajectoryTake(trendDirection),
    '',
    dataPoints < 10
      ? `**Note:** Limited data (${String(dataPoints)} points). Predictions improve with more tracking.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function executeProjectBehavioralTrajectory(
  params: { domain: string },
  ctx: unknown
): string {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const { currentState, trend, dataPoints } = computeDomainState(userId, params.domain);
  const trendMultiplier = trend === 'improving' ? 1.05 : trend === 'declining' ? 0.95 : 1;
  const projections = {
    month1: Math.min(100, Math.max(0, currentState * trendMultiplier)),
    month3: Math.min(100, Math.max(0, currentState * Math.pow(trendMultiplier, 3))),
    month6: Math.min(100, Math.max(0, currentState * Math.pow(trendMultiplier, 6))),
    month12: Math.min(100, Math.max(0, currentState * Math.pow(trendMultiplier, 12))),
  };

  const trajectory: Pick<
    BehavioralTrajectory,
    'domain' | 'currentState' | 'projections' | 'trendDirection' | 'interventionOpportunities'
  > = {
    domain: params.domain,
    currentState,
    projections,
    trendDirection: trend,
    interventionOpportunities: buildInterventions(trend, currentState),
  };

  log.info(
    { userId, domain: trajectory.domain, trend: trajectory.trendDirection },
    '📈 Behavioral trajectory projection'
  );

  return formatTrajectoryReport(trajectory, dataPoints);
}
