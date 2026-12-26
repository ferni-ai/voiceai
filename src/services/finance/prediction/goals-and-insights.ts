/**
 * Savings goal progress and proactive financial insight builders.
 *
 * @module services/finance/prediction/goals-and-insights
 */

import type {
  CashFlowForecast,
  FinancialInsight,
  GoalProgress,
  SavingsGoal,
  UserFinancialState,
} from './types.js';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_MONTH = MS_PER_DAY * 30;

export function calculateGoalProgress(goal: SavingsGoal, nowMs = Date.now()): GoalProgress {
  const percentComplete = (goal.currentAmount / goal.targetAmount) * 100;
  const remaining = goal.targetAmount - goal.currentAmount;

  const monthsRemaining = Math.max(0.1, (goal.targetDate.getTime() - nowMs) / MS_PER_MONTH);
  const monthlyNeeded = remaining / monthsRemaining;
  const onTrack = goal.monthlyContribution >= monthlyNeeded;

  const monthsToComplete =
    goal.monthlyContribution > 0 ? remaining / goal.monthlyContribution : Infinity;

  const projectedCompletion = new Date(nowMs);
  projectedCompletion.setMonth(projectedCompletion.getMonth() + Math.ceil(monthsToComplete));

  const surplus = goal.monthlyContribution - monthlyNeeded;

  let message: string;
  if (percentComplete >= 100) {
    message = `Congratulations! You've reached your ${goal.name} goal!`;
  } else if (onTrack) {
    message = `You're on track! At this rate, you'll reach your ${goal.name} goal ${Math.round(monthsToComplete)} months early.`;
  } else {
    const behindBy = Math.round(-surplus);
    message = `To reach your ${goal.name} goal on time, you'd need to save $${behindBy} more per month.`;
  }

  return {
    goal,
    percentComplete: Math.round(percentComplete * 10) / 10,
    onTrack,
    projectedCompletion,
    monthlyNeeded: Math.round(monthlyNeeded * 100) / 100,
    surplus: Math.round(surplus * 100) / 100,
    message,
  };
}

export function selectFinancialInsight(
  cashFlow: CashFlowForecast | null,
  state?: UserFinancialState
): FinancialInsight | null {
  if (cashFlow !== null && cashFlow.warnings.length > 0) {
    const warning = cashFlow.warnings[0];
    return {
      type: 'cash_flow',
      severity: warning.severity,
      insight: warning.message,
      suggestion:
        warning.type === 'overdraft_risk'
          ? 'This might be a good time to review upcoming expenses.'
          : undefined,
      data: { cashFlow },
    };
  }

  if (state !== undefined && state.anomalies.length > 0) {
    const anomaly = state.anomalies[0];
    return {
      type: 'anomaly',
      severity: anomaly.percentAboveNormal > 100 ? 'warning' : 'info',
      insight: anomaly.description,
      suggestion:
        anomaly.type === 'category_increase'
          ? "Want to talk about what's driving this?"
          : undefined,
      data: { anomaly },
    };
  }

  if (state?.subscriptions !== null && state?.subscriptions !== undefined) {
    if (state.subscriptions.changePercent > 20) {
      return {
        type: 'subscription',
        severity: 'info',
        insight: `Your subscriptions have increased ${state.subscriptions.changePercent}% recently (now $${state.subscriptions.totalMonthly}/month).`,
        suggestion: 'Would you like to review your subscriptions?',
        data: { subscriptions: state.subscriptions },
      };
    }
  }

  return null;
}

export function pickSuperhumanMoment(state: UserFinancialState, nowMs = Date.now()): string | null {
  const moments: string[] = [];

  const upcomingBills = state.bills.filter((b) => {
    const daysUntil = Math.ceil((b.dueDate.getTime() - nowMs) / MS_PER_DAY);
    return daysUntil > 0 && daysUntil <= 3;
  });

  if (upcomingBills.length > 0) {
    const bill = upcomingBills[0];
    const daysUntil = Math.ceil((bill.dueDate.getTime() - nowMs) / MS_PER_DAY);
    moments.push(
      `${bill.name} ($${bill.amount}) hits in ${daysUntil} days - just wanted you to know.`
    );
  }

  if (state.anomalies.length > 0) {
    const anomaly = state.anomalies[0];
    if (anomaly.type === 'category_increase' && anomaly.category !== undefined) {
      moments.push(
        `You've spent ${Math.round(anomaly.percentAboveNormal)}% more on ${anomaly.category} this month - stress spending?`
      );
    }
  }

  for (const goal of state.goals) {
    const progress = calculateGoalProgress(goal, nowMs);
    if (progress.percentComplete >= 90 && progress.percentComplete < 100) {
      moments.push(
        `You're ${Math.round(progress.percentComplete)}% to your ${goal.name} goal - so close!`
      );
    }
  }

  return moments.length > 0 ? moments[Math.floor(Math.random() * moments.length)] : null;
}
