/**
 * Proactive Insight Scan & Dashboard Builders
 *
 * Pure report builders for proactive insight scans and cross-domain dashboards
 * operating on plain financial/goal/trigger snapshots.
 *
 * @module tools/domains/research/insights/insights-dashboard-builders
 */

interface BudgetSnapshot {
  spent: number;
  monthlyLimit: number;
  categories: Array<{ name: string; spent: number; limit: number }>;
}

interface GoalSnapshot {
  name: string;
  currentAmount: number;
  targetAmount: number;
  deadline?: string | Date;
  isEmergencyFund?: boolean;
}

interface TriggerSnapshot {
  emotion: string;
}

interface ScanFinding {
  type: 'warning' | 'opportunity' | 'milestone' | 'pattern' | 'anomaly';
  severity: 'low' | 'medium' | 'high';
  title: string;
  insight: string;
  action?: string;
}

function formatPrioritySection(label: string, items: ScanFinding[]): string {
  if (items.length === 0) return '';
  let section = `${label}\n`;
  for (const item of items) {
    section += `\n**${item.title}**\n${item.insight}\n`;
    if (item.action) section += `→ *${item.action}*\n`;
  }
  return `${section}\n`;
}

export function buildProactiveScanReport(params: {
  scanDepth: 'quick' | 'standard' | 'deep';
  budget: BudgetSnapshot | undefined;
  goals: GoalSnapshot[];
  recentTriggers: TriggerSnapshot[];
  now: Date;
}): string {
  const { scanDepth, budget, goals, recentTriggers, now } = params;
  const insights: ScanFinding[] = [];

  if (budget) {
    const overCategories = budget.categories.filter((c) => c.spent > c.limit);
    if (overCategories.length > 0) {
      insights.push({
        type: 'warning',
        severity: overCategories.length > 2 ? 'high' : 'medium',
        title: 'Budget Categories Over Limit',
        insight: `${overCategories.length} categories are over budget: ${overCategories.map((c) => c.name).join(', ')}`,
        action: 'Review spending in these categories or adjust budget expectations',
      });
    }

    const percentUsed = (budget.spent / budget.monthlyLimit) * 100;
    const expectedPercent = (now.getDate() / 30) * 100;
    if (percentUsed > expectedPercent + 20) {
      insights.push({
        type: 'warning',
        severity: 'high',
        title: 'Spending Pace Alert',
        insight: `You've used ${Math.round(percentUsed)}% of your budget but we're only ${Math.round(expectedPercent)}% through the month`,
        action: 'Consider pausing discretionary spending or adjusting expectations',
      });
    }
  }

  goals.forEach((goal) => {
    const progress = goal.currentAmount / goal.targetAmount;

    if (progress > 0.9 && progress < 1) {
      insights.push({
        type: 'milestone',
        severity: 'low',
        title: `${goal.name} Almost Complete!`,
        insight: `You're ${Math.round(progress * 100)}% of the way to your goal!`,
        action: 'Celebrate the progress and push to the finish line',
      });
    }

    if (goal.deadline !== undefined && goal.deadline !== '') {
      const deadline = new Date(goal.deadline);
      const daysLeft = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      if (daysLeft <= 14 && progress < 0.8) {
        insights.push({
          type: 'warning',
          severity: 'high',
          title: `${goal.name} Deadline Approaching`,
          insight: `${daysLeft} days left but only ${Math.round(progress * 100)}% complete`,
          action: 'Accelerate contributions or adjust the timeline',
        });
      }
    }
  });

  if (recentTriggers.length >= 3) {
    const emotionCounts = recentTriggers.reduce(
      (acc, t) => {
        acc[t.emotion] = (acc[t.emotion] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );

    const dominantEmotion = Object.entries(emotionCounts).sort((a, b) => b[1] - a[1])[0];
    if (dominantEmotion && dominantEmotion[1] >= 3) {
      insights.push({
        type: 'pattern',
        severity: 'medium',
        title: 'Emotional Spending Pattern',
        insight: `"${dominantEmotion[0]}" appears ${dominantEmotion[1]} times in recent spending triggers`,
        action: `Address the underlying ${dominantEmotion[0]} rather than the spending`,
      });
    }
  }

  let response = `🔭 **PROACTIVE INSIGHT SCAN** (${scanDepth})\n\n`;
  if (insights.length === 0) {
    response += `**Status:** All clear! No significant patterns or concerns detected.\n\n`;
    response += `Your systems appear to be running smoothly. Keep doing what you're doing!\n\n`;
    response += `**Peter's Take:** Sometimes no news is the best news. Enjoy the smooth sailing.`;
    return response;
  }

  const highPriority = insights.filter((i) => i.severity === 'high');
  const mediumPriority = insights.filter((i) => i.severity === 'medium');
  const lowPriority = insights.filter((i) => i.severity === 'low');

  response += formatPrioritySection('🚨 **HIGH PRIORITY:**', highPriority);
  response += formatPrioritySection('⚠️ **WORTH WATCHING:**', mediumPriority);
  response += formatPrioritySection('📌 **GOOD TO KNOW:**', lowPriority);

  response += `\n**Peter's Take:**\n`;
  response += `Found ${insights.length} insights worth mentioning. `;
  response +=
    highPriority.length > 0
      ? `The high-priority items need attention soon.`
      : `Nothing urgent, but staying aware keeps you ahead of problems.`;
  return response;
}

export function buildInsightsDashboardReport(params: {
  includeRecommendations: boolean;
  budget: BudgetSnapshot | undefined;
  goals: GoalSnapshot[];
  triggers: TriggerSnapshot[];
  now: Date;
}): string {
  const { includeRecommendations, budget, goals, triggers, now } = params;
  const divider = `═══════════════════════════════════\n`;

  let response = `📊 **PETER'S INSIGHTS DASHBOARD**\n`;
  response += `Generated: ${now.toLocaleDateString()}\n\n`;

  response += `${divider}💰 **SPENDING**\n${divider}`;
  if (budget) {
    const percentUsed = Math.round((budget.spent / budget.monthlyLimit) * 100);
    const statusIcon = percentUsed > 100 ? '🔴' : percentUsed > 80 ? '🟡' : '🟢';
    response += `Status: ${statusIcon} ${percentUsed}% of monthly budget used\n`;
    response += `Spent: $${budget.spent.toLocaleString()} / $${budget.monthlyLimit.toLocaleString()}\n`;
    response += `Categories: ${budget.categories.length} tracked\n`;
    const overCount = budget.categories.filter((c) => c.spent > c.limit).length;
    if (overCount > 0) response += `⚠️ ${overCount} categories over budget\n`;
  } else {
    response += `Status: ⚪ No budget data\n`;
  }
  response += `\n`;

  response += `${divider}🎯 **GOALS**\n${divider}`;
  if (goals.length > 0) {
    response += `Active Goals: ${goals.length}\n`;
    goals.forEach((g) => {
      const progress = Math.round((g.currentAmount / g.targetAmount) * 100);
      const statusIcon =
        progress >= 100 ? '✅' : progress >= 75 ? '🟢' : progress >= 50 ? '🟡' : '🔴';
      response += `${statusIcon} ${g.name}: ${progress}%\n`;
    });
  } else {
    response += `Status: ⚪ No active goals\n`;
  }
  response += `\n`;

  response += `${divider}🧠 **BEHAVIORAL PATTERNS**\n${divider}`;
  if (triggers.length > 0) {
    response += `Triggers Logged: ${triggers.length}\n`;
    const emotions = triggers.reduce(
      (acc, t) => {
        acc[t.emotion] = (acc[t.emotion] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>
    );
    const topEmotions = Object.entries(emotions)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    response += `Top Triggers: ${topEmotions.map(([e, c]) => `${e} (${c})`).join(', ')}\n`;
  } else {
    response += `Status: ⚪ No behavioral data yet\n`;
  }
  response += `\n`;

  response += `${divider}🔗 **CROSS-DOMAIN INSIGHTS**\n${divider}`;
  const crossInsights: string[] = [];
  if (budget && triggers.length > 3) {
    crossInsights.push(
      'Spending patterns show emotional correlation - triggers are affecting budget'
    );
  }
  if (goals.length > 0 && budget) {
    const savingsGoal = goals.find(
      (g) => g.name.toLowerCase().includes('sav') || g.isEmergencyFund
    );
    if (savingsGoal && budget.spent > budget.monthlyLimit * 0.9) {
      crossInsights.push('High spending may be impacting savings goal progress');
    }
  }
  if (crossInsights.length > 0) {
    crossInsights.forEach((i) => {
      response += `• ${i}\n`;
    });
  } else {
    response += `• Insufficient data for cross-domain analysis\n`;
    response += `• Continue tracking to reveal connections\n`;
  }
  response += `\n`;

  if (includeRecommendations) {
    response += `${divider}💡 **PETER'S RECOMMENDATIONS**\n${divider}`;
    response += `1. Keep tracking - patterns emerge over time\n`;
    response += `2. Focus on one high-priority item this week\n`;
    response += `3. Schedule a weekly 5-minute review\n\n`;
  }

  response += `**Peter's Take:**\n`;
  response += `This dashboard is your command center. The more data you feed it, the smarter it gets. `;
  response += `The patterns are there—we just need time to find them.`;
  return response;
}
