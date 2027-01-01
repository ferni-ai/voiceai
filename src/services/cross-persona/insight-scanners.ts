/**
 * Pure team-status insight derivation rules for Cross-Persona Insights.
 *
 * @module services/cross-persona/insight-scanners
 */

import type { NewCrossPersonaInsight, TeamStatusSummary } from './insight-types.js';

function deriveFinancialInsights(status: TeamStatusSummary): NewCrossPersonaInsight[] {
  const out: NewCrossPersonaInsight[] = [];

  if (status.financialHealth.recentStressTriggers >= 2) {
    out.push({
      source: 'peter',
      target: 'maya',
      priority: 'high',
      content: `I noticed ${status.financialHealth.recentStressTriggers} stress-driven purchases recently. There might be an emotional pattern here - a healthy coping habit could help.`,
      category: 'stress-spending-pattern',
      proactive: true,
      oneTime: true,
    });
  }

  if (status.financialHealth.budgetUsedPercent > 75) {
    out.push({
      source: 'peter',
      target: 'jordan',
      priority: 'normal',
      content: `Budget is ${status.financialHealth.budgetUsedPercent}% used this month. Worth keeping in mind for any new plans.`,
      category: 'budget-awareness',
      proactive: false,
      oneTime: true,
    });
  }

  if (status.goalStatus.totalSaved > 0) {
    out.push({
      source: 'peter',
      target: 'all',
      priority: 'low',
      content: `$${status.goalStatus.totalSaved.toLocaleString()} saved toward goals. Every dollar is a vote for the future you want.`,
      category: 'savings-encouragement',
      proactive: false,
      oneTime: true,
    });
  }

  return out;
}

function deriveHabitInsights(status: TeamStatusSummary): NewCrossPersonaInsight[] {
  const out: NewCrossPersonaInsight[] = [];

  if (status.habitHealth.activeHabits >= 1 && status.habitHealth.totalStreakDays >= 3) {
    const plural = status.habitHealth.activeHabits > 1 ? 's' : '';
    out.push({
      source: 'maya',
      target: 'jordan',
      priority: 'normal',
      content: `${status.habitHealth.activeHabits} active habit${plural} with ${status.habitHealth.totalStreakDays} total streak days. Consistency is building - great foundation for goals.`,
      category: 'habit-momentum',
      proactive: false,
      oneTime: true,
    });
  }

  if (status.habitHealth.keystoneActive) {
    out.push({
      source: 'maya',
      target: 'all',
      priority: 'high',
      content: `The keystone habit is holding strong! This one habit is making everything else easier. Protect it.`,
      category: 'keystone-celebration',
      proactive: true,
      oneTime: true,
    });
  }

  if (status.habitHealth.totalStreakDays >= 7) {
    out.push({
      source: 'maya',
      target: 'all',
      priority: 'normal',
      content: `${status.habitHealth.totalStreakDays} total streak days! Every day you show up, you're building a new identity.`,
      category: 'streak-milestone',
      proactive: true,
      oneTime: true,
    });
  }

  if (status.habitHealth.atRiskCount >= 1) {
    const plural = status.habitHealth.atRiskCount > 1 ? 's' : '';
    out.push({
      source: 'system',
      target: 'maya',
      priority: 'high',
      content: `${status.habitHealth.atRiskCount} habit${plural} might need attention - a streak was broken. Remember: setbacks are data, not failure.`,
      category: 'habit-support-needed',
      proactive: true,
      oneTime: true,
    });
  }

  return out;
}

function deriveGoalAndTeamInsights(status: TeamStatusSummary): NewCrossPersonaInsight[] {
  const out: NewCrossPersonaInsight[] = [];

  if (status.goalStatus.nearingCompletion >= 1) {
    const phrase =
      status.goalStatus.nearingCompletion >= 2 ? 'nearly complete' : 'approaching completion';
    out.push({
      source: 'jordan',
      target: 'nayan',
      priority: 'normal',
      content: `A goal is ${phrase}. This might be a good time for reflection on what comes next.`,
      category: 'transition-reflection',
      proactive: false,
      oneTime: true,
    });
  }

  if (status.goalStatus.activeGoals >= 1) {
    const plural = status.goalStatus.activeGoals > 1 ? 's' : '';
    out.push({
      source: 'jordan',
      target: 'all',
      priority: 'low',
      content: `${status.goalStatus.activeGoals} active goal${plural} in progress. Each one represents a commitment to your future self.`,
      category: 'goals-acknowledgment',
      proactive: false,
      oneTime: true,
    });
  }

  const overallHealthy =
    status.habitHealth.atRiskCount === 0 &&
    status.financialHealth.budgetUsedPercent < 80 &&
    status.financialHealth.recentStressTriggers === 0;

  if (overallHealthy && status.habitHealth.activeHabits > 0) {
    out.push({
      source: 'ferni',
      target: 'all',
      priority: 'low',
      content: status.financialHealth.hasBudget
        ? `Things are looking balanced across the board. Habits are on track, spending is mindful. Keep going!`
        : `Your habits are on track right now. Keep going!`,
      category: 'overall-wellness',
      proactive: false,
      oneTime: true,
    });
  }

  if (status.habitHealth.totalStreakDays > 0 || status.goalStatus.activeGoals > 0) {
    out.push({
      source: 'nayan',
      target: 'all',
      priority: 'low',
      content: `You're building something meaningful here. Take a moment to notice how far you've come.`,
      category: 'wisdom-reflection',
      proactive: false,
      oneTime: true,
    });
  }

  return out;
}

/** Derive cross-persona insights from a computed TeamStatusSummary. */
export function deriveTeamStatusInsights(status: TeamStatusSummary): NewCrossPersonaInsight[] {
  return [
    ...deriveFinancialInsights(status),
    ...deriveHabitInsights(status),
    ...deriveGoalAndTeamInsights(status),
  ];
}
