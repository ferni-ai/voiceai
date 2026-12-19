/**
 * Cross-Domain Insights Synthesis & Anomaly Reporting
 *
 * Pure correlation finder, proactive insight generator, cross-domain synthesis
 * builder, and anomaly report formatter.
 *
 * @module tools/domains/research/insights/insights-synthesis
 */

import type {
  CorrelationInsight,
  CrossDomainSnapshot,
  GoalSignal,
  HabitSignal,
  ProactiveInsight,
  SpendingSignal,
} from '../insights-analysis.js';

export const NOT_ENOUGH_DATA =
  "I don't have enough of your real data yet to find patterns: there's no budget, habit log, or savings goal on file for you. Calendar and portfolio data aren't connected to this analysis. Once you track some spending or set a savings goal, I can look for connections.";

export function hasAnySignal(snapshot: CrossDomainSnapshot): boolean {
  return Boolean(
    snapshot.spending.length > 0 ||
    snapshot.time ||
    snapshot.habits ||
    snapshot.goals ||
    snapshot.wealth
  );
}

export function findCorrelations(snapshot: CrossDomainSnapshot): CorrelationInsight[] {
  const correlations: CorrelationInsight[] = [];

  if (
    snapshot.time?.calendarDensity === 'heavy' ||
    snapshot.time?.calendarDensity === 'overloaded'
  ) {
    const diningSpend = snapshot.spending.find((s) => s.category === 'Dining');
    if (diningSpend && diningSpend.trend === 'up') {
      correlations.push({
        domains: ['time', 'money'],
        pattern: 'Calendar overload is driving dining spending up',
        confidence: 'high',
        actionable: true,
        recommendation: 'Create calendar space for meal prep OR budget for the dining increase',
      });
    }
  }

  if (snapshot.habits && snapshot.habits.recentSetbacks.length > 0) {
    const shoppingAnomaly = snapshot.spending.find((s) => s.category === 'Shopping' && s.anomaly);
    if (shoppingAnomaly) {
      correlations.push({
        domains: ['habits', 'money'],
        pattern: 'Habit setbacks correlating with compensatory shopping',
        confidence: 'medium',
        actionable: true,
        recommendation: 'Address the habit setback - the shopping will decrease naturally',
      });
    }
  }

  if (
    snapshot.wealth?.checkFrequency === 'anxious' ||
    snapshot.wealth?.checkFrequency === 'elevated'
  ) {
    if (
      snapshot.time?.calendarDensity === 'heavy' ||
      (snapshot.habits?.consistencyScore ?? 1) < 0.7
    ) {
      correlations.push({
        domains: ['wealth', 'time', 'habits'],
        pattern: 'Portfolio checking elevated during high-stress period',
        confidence: 'high',
        actionable: true,
        recommendation:
          'The portfolio anxiety is a symptom. Address the calendar/habit stress first.',
      });
    }
  }

  if (
    snapshot.goals &&
    snapshot.goals.stalledGoals >= 2 &&
    snapshot.habits &&
    !snapshot.habits.keystoneHabitActive
  ) {
    correlations.push({
      domains: ['goals', 'habits'],
      pattern: 'Stalled goals without supporting keystone habits',
      confidence: 'high',
      actionable: true,
      recommendation: 'Install ONE keystone habit - goals will start moving again',
    });
  }

  return correlations;
}

function generateProactiveInsights(snapshot: CrossDomainSnapshot): ProactiveInsight[] {
  const insights: ProactiveInsight[] = [];

  for (const anomaly of snapshot.spending.filter((s) => s.anomaly)) {
    insights.push({
      type: 'anomaly',
      severity: 'attention',
      title: `Unusual ${anomaly.category} Pattern`,
      insight: `Your ${anomaly.category.toLowerCase()} spending shows an unusual pattern${anomaly.triggerPattern ? ` (${anomaly.triggerPattern})` : ''}.`,
      evidence: [`${anomaly.category}: $${anomaly.amount} trending ${anomaly.trend}`],
      recommendation: `Let's dig into what's triggering this pattern.`,
      connectedDomains: ['money'],
    });
  }

  if (snapshot.time?.calendarDensity === 'overloaded') {
    insights.push({
      type: 'warning',
      severity: 'urgent',
      title: 'Calendar Overload Detected',
      insight:
        'Your calendar is unsustainably packed. This affects EVERYTHING - spending, habits, goals, decisions.',
      evidence: [
        `${snapshot.time.meetingHeavyDays} heavy meeting days per week`,
        `Only ${snapshot.time.freeTimeBlocks} free time blocks`,
        `${Math.round(snapshot.time.productiveHoursRatio * 100)}% productive hours ratio`,
      ],
      recommendation: 'Protect 2-3 time blocks this week. Everything else depends on this.',
      connectedDomains: ['time', 'habits', 'goals', 'money'],
    });
  }

  if (snapshot.goals && snapshot.goals.upcomingMilestones.length > 0) {
    const milestone = snapshot.goals.upcomingMilestones[0];
    insights.push({
      type: 'prediction',
      severity: 'info',
      title: 'Milestone Approaching',
      insight: `${milestone} is coming up. Based on patterns, you may need to adjust spending or time allocation.`,
      evidence: [`Upcoming: ${milestone}`],
      recommendation: "Review progress and identify any gaps now while there's time.",
      connectedDomains: ['goals', 'money', 'time'],
    });
  }

  if (snapshot.wealth && snapshot.wealth.checkFrequency !== 'healthy') {
    insights.push({
      type: 'warning',
      severity: snapshot.wealth.checkFrequency === 'anxious' ? 'urgent' : 'attention',
      title: 'Investment Behavior Pattern',
      insight:
        'Your portfolio checking frequency suggests anxiety. This often leads to worse investment decisions.',
      evidence: [`Check frequency: ${snapshot.wealth.checkFrequency}`],
      recommendation: "Reduce checking to weekly. Focus on what's actually stressing you.",
      connectedDomains: ['wealth', 'habits'],
    });
  }

  if (
    snapshot.habits &&
    !snapshot.habits.keystoneHabitActive &&
    snapshot.habits.consistencyScore < 0.75
  ) {
    insights.push({
      type: 'opportunity',
      severity: 'attention',
      title: 'Keystone Habit Opportunity',
      insight:
        "You don't have a keystone habit active. This is the highest-leverage change you could make.",
      evidence: [
        `Current consistency: ${Math.round(snapshot.habits.consistencyScore * 100)}%`,
        `Recent setbacks: ${snapshot.habits.recentSetbacks.length}`,
      ],
      recommendation:
        'Choose ONE habit (exercise, morning routine, or sleep) to make non-negotiable.',
      connectedDomains: ['habits', 'goals', 'money', 'time'],
    });
  }

  return insights;
}

export function synthesizeInsights(snapshot: CrossDomainSnapshot): string {
  const { correlations } = snapshot;
  const proactiveInsights = generateProactiveInsights(snapshot);

  const sources = [
    snapshot.spending.length > 0 && 'spending',
    snapshot.time && 'calendar',
    snapshot.habits && 'habits',
    snapshot.goals && 'goals',
    snapshot.wealth && 'investment behavior',
  ].filter(Boolean);

  let synthesis = `🔬 **CROSS-DOMAIN INSIGHT SYNTHESIS**\n\n`;
  synthesis += `**The Big Picture:**\n`;
  synthesis += `I looked across your ${sources.join(', ')}. Here's what I see:\n\n`;

  const urgentInsights = proactiveInsights.filter((i) => i.severity === 'urgent');
  const attentionInsights = proactiveInsights.filter((i) => i.severity === 'attention');

  if (urgentInsights.length > 0) {
    synthesis += `🚨 **Needs Immediate Attention:**\n`;
    for (const insight of urgentInsights) {
      synthesis += `• **${insight.title}:** ${insight.insight}\n`;
    }
    synthesis += '\n';
  }

  if (attentionInsights.length > 0) {
    synthesis += `⚠️ **Worth Watching:**\n`;
    for (const insight of attentionInsights) {
      synthesis += `• **${insight.title}:** ${insight.insight}\n`;
    }
    synthesis += '\n';
  }

  if (correlations.length > 0) {
    synthesis += `🔗 **Connections I Found:**\n`;
    for (const corr of correlations) {
      synthesis += `• ${corr.pattern} (${corr.domains.join(' × ')})\n`;
    }
    synthesis += '\n';
  }

  const actionableCorrelation = correlations.find((c) => c.actionable && c.confidence === 'high');
  if (actionableCorrelation) {
    synthesis += `💡 **My Top Recommendation:**\n`;
    synthesis += `${actionableCorrelation.recommendation}\n\n`;
  }

  synthesis += `Want me to dig deeper into any of these patterns?`;
  return synthesis;
}

export function formatAnomalyReport(
  domain: 'spending' | 'habits' | 'time' | 'goals' | 'wealth' | 'all',
  spending: SpendingSignal[],
  habits: HabitSignal | null,
  goals: GoalSignal | null
): string {
  const anomalies: string[] = [];
  for (const item of spending.filter((s) => s.anomaly)) {
    anomalies.push(
      `📊 **${item.category} spending:** flagged as unusual${item.triggerPattern ? ` (${item.triggerPattern})` : ''}`
    );
  }
  if (habits && habits.recentSetbacks.length > 0) {
    anomalies.push(`💔 **Habits:** ${habits.recentSetbacks.join('; ')}`);
  }
  if (goals && goals.stalledGoals > 0) {
    anomalies.push(`🎯 **Goals:** ${goals.stalledGoals} of ${goals.activeGoals} not on track`);
  }

  if (anomalies.length === 0) {
    if (domain === 'time' || domain === 'wealth') {
      return `I can't check your ${domain === 'time' ? 'calendar' : 'portfolio'} yet: that data isn't connected to this tool.`;
    }
    const hasData = spending.length > 0 || habits !== null || goals !== null;
    return hasData
      ? `Nothing stands out in the data I have for ${domain === 'all' ? 'your life' : domain}.`
      : NOT_ENOUGH_DATA;
  }

  return `🔍 **ANOMALIES DETECTED:**\n\n${anomalies.join('\n\n')}\n\nThese are signals, not verdicts. Want me to dig into any of them?`;
}
