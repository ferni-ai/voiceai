/**
 * Prompt & discovery formatters for Cross-Persona Insight briefings.
 *
 * @module services/cross-persona/insight-briefing-formatter
 */

import {
  priorityToEmoji,
  type CrossPersonaInsight,
  type InsightBriefing,
  type TeamStatusSummary,
} from './insight-types.js';

/** Build deduplicated proactive discovery lines for a handoff briefing. */
export function buildProactiveDiscoveries(
  teamStatus: TeamStatusSummary,
  proactiveNotes: CrossPersonaInsight[]
): string[] {
  const discoveries: string[] = [];

  for (const insight of proactiveNotes) {
    discoveries.push(`From ${insight.source}: ${insight.content}`);
  }

  if (teamStatus.habitHealth.keystoneActive) {
    discoveries.push('Keystone habit driving momentum - foundation is solid');
  }
  if (teamStatus.goalStatus.nearingCompletion > 0) {
    discoveries.push(
      `${teamStatus.goalStatus.nearingCompletion} goal(s) close to completion - celebration opportunity`
    );
  }
  if (teamStatus.goalStatus.activeGoals > 0 && !teamStatus.financialHealth.savingsOnTrack) {
    discoveries.push('Savings may need attention - some goals falling behind timeline');
  }

  return [...new Set(discoveries)];
}

/** Format insight briefing as prompt injection. */
export function formatInsightBriefingForPrompt(briefing: InsightBriefing): string {
  const lines: string[] = [];

  lines.push('[CROSS-TEAM BRIEFING]');
  lines.push('\n=== TEAM STATUS ===');

  const { teamStatus } = briefing;
  const keystoneMark = teamStatus.habitHealth.keystoneActive ? '✅' : '❌';
  lines.push(
    `• Habits: ${teamStatus.habitHealth.activeHabits} active, ${teamStatus.habitHealth.totalStreakDays} streak days, keystone ${keystoneMark}`
  );
  lines.push(
    `• Goals: ${teamStatus.goalStatus.activeGoals} active, ${teamStatus.goalStatus.nearingCompletion} near completion, $${teamStatus.goalStatus.totalSaved.toLocaleString()} saved`
  );
  const budgetText = teamStatus.financialHealth.hasBudget
    ? `${teamStatus.financialHealth.budgetUsedPercent}% used`
    : 'none set';
  lines.push(
    `• Budget: ${budgetText}, ${teamStatus.financialHealth.recentStressTriggers} stress triggers recently`
  );

  if (briefing.incomingInsights.length > 0) {
    lines.push('\n=== INSIGHTS FROM TEAM ===');
    for (const insight of briefing.incomingInsights) {
      lines.push(`${priorityToEmoji(insight.priority)} [${insight.source}]: ${insight.content}`);
    }
  }

  if (briefing.proactiveDiscoveries.length > 0) {
    lines.push('\n=== PROACTIVE DISCOVERIES ===');
    for (const discovery of briefing.proactiveDiscoveries.slice(0, 3)) {
      lines.push(`• ${discovery}`);
    }
  }

  return lines.join('\n');
}

/** Format synchronous insight context block for legacy prompt injection. */
export function formatInsightContextLines(
  insights: CrossPersonaInsight[],
  maxInsights = 5
): string {
  if (insights.length === 0) {
    return '';
  }
  const lines: string[] = ['[CROSS-TEAM INSIGHTS]'];
  for (const insight of insights.slice(0, maxInsights)) {
    lines.push(`${priorityToEmoji(insight.priority)} [${insight.source}]: ${insight.content}`);
  }
  return lines.join('\n');
}
