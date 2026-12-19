/**
 * Goal Success Predictor execution handlers for Predictive Personal Modeling.
 */

import { getLogger } from '../../../../../utils/safe-logger.js';
import type { GoalPrediction } from '../types.js';
import { getUserIdFromContext } from '../firestore-persistence.js';
import {
  SECTION_DIVIDER,
  calculateGoalVelocity,
  goalStore,
  hydrateGoalsFromFirestore,
  predictCompletionDate,
  syncGoalToFirestore,
  type GoalRecord,
} from './store.js';

const log = getLogger();

function computeSuccessProbability(
  goal: GoalRecord,
  velocity: number,
  expectedProgress: number | null,
  historicalSuccessRate: number
): number {
  let prob = 50;
  if (velocity > 0) {
    prob += 15;
    if (velocity > 2) prob += 10;
  } else {
    prob -= 20;
  }

  if (expectedProgress !== null) {
    if (goal.currentProgress >= expectedProgress) prob += 15;
    else if (goal.currentProgress < expectedProgress - 20) prob -= 15;
  }

  prob = prob * 0.7 + historicalSuccessRate * 0.3;
  return Math.max(5, Math.min(95, prob));
}

function buildGoalFactors(
  goal: GoalRecord,
  velocity: number,
  expectedProgress: number | null,
  historicalSuccessRate: number
): { riskFactors: string[]; successFactors: string[] } {
  const riskFactors: string[] = [];
  if (velocity <= 0) riskFactors.push('Stalled momentum - no recent progress');
  if (goal.milestones.length < 5) riskFactors.push('Limited data for accurate prediction');
  if (expectedProgress !== null && goal.currentProgress < expectedProgress - 10) {
    riskFactors.push('Behind schedule');
  }

  const successFactors: string[] = [];
  if (velocity > 0) successFactors.push('Positive momentum');
  if (goal.currentProgress > 50) successFactors.push('Past the halfway point');
  if (historicalSuccessRate > 60) successFactors.push('Strong track record');

  return { riskFactors, successFactors };
}

function formatGoalPredictionReport(input: {
  goal: GoalRecord;
  prediction: Pick<
    GoalPrediction,
    'goalName' | 'successProbability' | 'predictedCompletionDate' | 'successFactors'
  >;
  velocity: number;
  expectedProgress: number | null;
  historicalSuccessRate: number;
  riskFactors: readonly string[];
}): string {
  const { goal, prediction, velocity, expectedProgress, historicalSuccessRate, riskFactors } =
    input;
  const hasRisks = riskFactors.length > 0;
  const hasSuccess = prediction.successFactors.length > 0;

  return [
    '🔮 **GOAL SUCCESS PREDICTION**',
    '',
    `Goal: "${prediction.goalName}"`,
    `Current Progress: ${String(goal.currentProgress)}%`,
    '',
    SECTION_DIVIDER,
    `🎯 **SUCCESS PROBABILITY: ${String(Math.round(prediction.successProbability))}%**`,
    SECTION_DIVIDER,
    '',
    prediction.predictedCompletionDate !== null
      ? `📅 **Predicted Completion:** ${prediction.predictedCompletionDate.toLocaleDateString()}`
      : '📅 **Predicted Completion:** Unable to predict (need more velocity data)',
    '',
    SECTION_DIVIDER,
    '📈 **PREDICTION FACTORS**',
    SECTION_DIVIDER,
    '',
    `• Current velocity: ${velocity > 0 ? `+${(velocity * 7).toFixed(1)}%/week` : 'Stalled'}`,
    `• Progress vs expectation: ${expectedProgress !== null ? (goal.currentProgress - expectedProgress > 0 ? 'Ahead' : 'Behind') : 'No deadline set'}`,
    `• Your historical success rate: ${String(Math.round(historicalSuccessRate))}%`,
    '',
    hasRisks ? SECTION_DIVIDER : '',
    hasRisks ? '🔴 **RISK FACTORS**' : '',
    hasRisks ? SECTION_DIVIDER : '',
    ...riskFactors.map((r) => `• ${r}`),
    '',
    hasSuccess ? SECTION_DIVIDER : '',
    hasSuccess ? '🟢 **SUCCESS FACTORS**' : '',
    hasSuccess ? SECTION_DIVIDER : '',
    ...prediction.successFactors.map((s) => `• ${s}`),
    '',
    SECTION_DIVIDER,
    '💡 **TO IMPROVE PROBABILITY**',
    SECTION_DIVIDER,
    '',
    velocity <= 0 ? '• Take ONE small action today to restart momentum' : '',
    goal.currentProgress < 50 ? '• Break the goal into smaller milestones' : '',
    '• Track progress more frequently (builds accountability)',
    riskFactors.length > 2 ? '• Consider if this goal needs to be redefined' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executeRecordGoalProgress(
  params: { goalName: string; currentProgress: number; notes?: string },
  ctx: unknown
): Promise<string> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const userGoals = goalStore.get(userId) ?? [];
  let goal = userGoals.find((g) => g.name.toLowerCase() === params.goalName.toLowerCase());

  if (goal === undefined) {
    goal = {
      id: `goal_${String(Date.now())}`,
      name: params.goalName,
      type: 'custom',
      startDate: new Date(),
      currentProgress: params.currentProgress,
      milestones: [{ date: new Date(), progress: params.currentProgress }],
      status: 'active',
    };
    userGoals.push(goal);
  } else {
    goal.currentProgress = params.currentProgress;
    goal.milestones.push({ date: new Date(), progress: params.currentProgress });
    if (params.currentProgress >= 100) goal.status = 'completed';
  }

  goalStore.set(userId, userGoals);
  await syncGoalToFirestore(userId, goal);

  const velocity = calculateGoalVelocity(goal.milestones);
  const predictedDate = predictCompletionDate(params.currentProgress, velocity);

  return [
    `✅ Progress recorded: ${params.goalName}`,
    '',
    `📊 Current: ${String(params.currentProgress)}%`,
    goal.milestones.length > 2 ? `📈 Velocity: ${(velocity * 7).toFixed(1)}% per week` : '',
    predictedDate !== null ? `🎯 Predicted completion: ${predictedDate.toLocaleDateString()}` : '',
    '',
    goal.milestones.length < 5
      ? `Track ${String(5 - goal.milestones.length)} more updates for accurate predictions.`
      : 'I have enough data to predict your success probability!',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function executePredictGoalSuccess(
  params: { goalName: string },
  ctx: unknown
): Promise<string> {
  const userId = getUserIdFromContext(ctx);
  if (userId === null || userId === '') return 'I need to know who you are.';

  const userGoals = await hydrateGoalsFromFirestore(userId);
  const goal = userGoals.find((g) => g.name.toLowerCase().includes(params.goalName.toLowerCase()));

  if (goal === undefined) {
    return [
      '📊 **GOAL PREDICTION**',
      '',
      `I don't have data on "${params.goalName}".`,
      '',
      '**To get predictions:**',
      '1. Record goal progress regularly',
      '2. Include milestones when tracking',
      '3. At least 3-5 data points needed',
      '',
      'Your current goals:',
      ...userGoals.map((g) => `• ${g.name} (${String(g.currentProgress)}%)`),
    ].join('\n');
  }

  const velocity = calculateGoalVelocity(goal.milestones);
  const daysSinceStart = (Date.now() - goal.startDate.getTime()) / (1000 * 60 * 60 * 24);
  const expectedProgress =
    goal.targetDate !== undefined
      ? (daysSinceStart /
          ((goal.targetDate.getTime() - goal.startDate.getTime()) / (1000 * 60 * 60 * 24))) *
        100
      : null;

  const completedGoals = userGoals.filter((g) => g.status === 'completed').length;
  const abandonedGoals = userGoals.filter((g) => g.status === 'abandoned').length;
  const historicalSuccessRate =
    completedGoals + abandonedGoals > 0
      ? (completedGoals / (completedGoals + abandonedGoals)) * 100
      : 50;

  const successProbability = computeSuccessProbability(
    goal,
    velocity,
    expectedProgress,
    historicalSuccessRate
  );
  const predictedCompletionDate = predictCompletionDate(goal.currentProgress, velocity);
  const { riskFactors, successFactors } = buildGoalFactors(
    goal,
    velocity,
    expectedProgress,
    historicalSuccessRate
  );

  log.info({ userId, goal: goal.name, probability: successProbability }, '🔮 Goal prediction');

  return formatGoalPredictionReport({
    goal,
    prediction: {
      goalName: goal.name,
      successProbability,
      predictedCompletionDate,
      successFactors,
    },
    velocity,
    expectedProgress,
    historicalSuccessRate,
    riskFactors,
  });
}
