/**
 * Goal Management Response Formatters
 *
 * Pure markdown formatters for Jordan's goal management, life portfolio,
 * and quarterly review tool responses.
 *
 * @module tools/domains/life-planning/goals/goal-formatters
 */

import { GOAL_TEMPLATES } from './goal-templates.js';
import type {
  Goal,
  GoalCategory,
  GoalReflection,
  GoalStatus,
  GoalTimeframe,
  LifePortfolio,
} from './goal-types.js';

const STATUS_ORDER: GoalStatus[] = [
  'at-risk',
  'in-progress',
  'on-track',
  'not-started',
  'completed',
];

const STATUS_EMOJI: Record<GoalStatus, string> = {
  'not-started': '⬜',
  'in-progress': '🟡',
  'on-track': '🟢',
  'at-risk': '🔴',
  completed: '✅',
  abandoned: '⛔',
};

const FOCUS_EMOJI: Record<string, string> = {
  maintain: '🟢',
  improve: '🟡',
  transform: '🔴',
};

const REFLECTION_EMOJI: Record<GoalReflection['type'], string> = {
  'check-in': '📝',
  celebration: '🎉',
  obstacle: '🚧',
  lesson: '💡',
  pivot: '🔄',
};

function calculateOverallProgress(userGoals: Goal[]): number {
  if (userGoals.length === 0) return 0;
  const totalProgress = userGoals.reduce((sum, g) => sum + g.progressPercent, 0);
  return Math.round(totalProgress / userGoals.length);
}

export function formatGoalCreated(params: {
  title: string;
  category: GoalCategory;
  timeframe: GoalTimeframe;
  parsedDate?: Date;
  targetValue?: number;
  unit?: string;
}): string {
  const { title, category, timeframe, parsedDate, targetValue, unit } = params;
  let response = `🎯 **New Goal Created!**\n\n`;
  response += `**"${title}"**\n`;
  response += `📂 Category: ${category}\n`;
  response += `⏱️ Timeframe: ${timeframe}\n`;
  if (parsedDate) {
    response += `📅 Target: ${parsedDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}\n`;
  }
  if (targetValue && unit) {
    response += `🎯 Target: ${targetValue.toLocaleString()} ${unit}\n`;
  }

  response += `\n**Tips for "${category}" goals:**\n`;
  GOAL_TEMPLATES[category].questions.slice(0, 2).forEach((q) => {
    response += `• ${q}\n`;
  });

  response += `\nWant to break this down into milestones?`;
  return response;
}

export function formatGoalProgressUpdated(updated: Goal, previousProgress: number): string {
  let response = `📊 **Goal Updated: "${updated.title}"**\n\n`;
  response += `**Progress:** ${updated.progressPercent}%`;
  if (previousProgress !== updated.progressPercent) {
    const change = updated.progressPercent - previousProgress;
    response += ` (${change > 0 ? '+' : ''}${change}%)\n`;
  } else {
    response += '\n';
  }

  if (updated.targetValue && updated.currentValue !== undefined) {
    response += `**Value:** ${updated.currentValue.toLocaleString()} / ${updated.targetValue.toLocaleString()} ${updated.unit || ''}\n`;
  }
  response += `**Status:** ${updated.status}\n`;

  if (updated.status === 'completed') {
    response += `\n🎉 **GOAL COMPLETED!** Amazing work! This is worth celebrating!\n`;
  } else if (updated.progressPercent >= 75) {
    response += `\n🔥 You're in the home stretch! Keep that momentum!\n`;
  } else if (updated.progressPercent >= 50) {
    response += `\n💪 Halfway there! You've got this!\n`;
  } else if (updated.progressPercent >= 25) {
    response += `\n👍 Making progress! Every step counts!\n`;
  }

  return response;
}

export function formatGoalsSummary(userGoals: Goal[], category: string, timeframe: string): string {
  if (userGoals.length === 0) {
    return `No goals found${category !== 'all' ? ` in ${category}` : ''}${timeframe !== 'all' ? ` for ${timeframe}` : ''}. Ready to set some?`;
  }

  const overallProgress = calculateOverallProgress(userGoals);
  const completed = userGoals.filter((g) => g.status === 'completed').length;
  const atRisk = userGoals.filter((g) => g.status === 'at-risk').length;

  let response = `📋 **Goals Summary**\n\n`;
  response += `**Total:** ${userGoals.length} goals | **Completed:** ${completed} | **At Risk:** ${atRisk}\n`;
  response += `**Overall Progress:** ${overallProgress}%\n\n`;

  STATUS_ORDER.forEach((status) => {
    const statusGoals = userGoals.filter((g) => g.status === status);
    if (statusGoals.length > 0) {
      response += `**${status.toUpperCase()}**\n`;
      statusGoals.forEach((g) => {
        response += `${STATUS_EMOJI[status]} ${g.title} (${g.progressPercent}%)\n`;
      });
      response += '\n';
    }
  });

  return response;
}

export function formatMilestoneAdded(
  goal: Goal,
  milestoneTitle: string,
  parsedDate?: Date
): string {
  let response = `✨ **Milestone Added to "${goal.title}"**\n\n`;
  response += `**New Milestone:** ${milestoneTitle}\n`;
  if (parsedDate) {
    response += `**Target:** ${parsedDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}\n`;
  }
  response += `\n**All Milestones (${goal.milestones.length}):**\n`;
  goal.milestones.forEach((m, i) => {
    response += `${m.completed ? '✅' : '☐'} ${i + 1}. ${m.title}\n`;
  });
  return response;
}

export function formatLifePortfolio(portfolio: LifePortfolio): string {
  let response = `🌟 **Your Life Portfolio**\n\n`;
  response += `**Overall Life Satisfaction:** ${portfolio.overallScore}/10\n\n`;

  const sortedCategories = Object.values(portfolio.categories).sort(
    (a, b) => a.satisfaction - b.satisfaction
  );

  sortedCategories.forEach((cat) => {
    const goalCount = cat.goals.length;
    const activeGoals = cat.goals.filter(
      (g) => g.status !== 'completed' && g.status !== 'abandoned'
    ).length;
    const bar = '█'.repeat(cat.satisfaction) + '░'.repeat(10 - cat.satisfaction);

    response += `**${cat.category.toUpperCase()}** ${FOCUS_EMOJI[cat.focus]}\n`;
    response += `${bar} ${cat.satisfaction}/10\n`;
    response += `Goals: ${activeGoals} active / ${goalCount} total\n\n`;
  });

  response += `---\n`;
  response += `💡 **Focus Areas:** Categories marked 🔴 need transformation\n`;
  response += `Update satisfaction scores with "rate my [category] a [1-10]"`;
  return response;
}

export function formatPortfolioSatisfactionUpdated(
  category: GoalCategory,
  satisfaction: number,
  focus: 'maintain' | 'improve' | 'transform' | undefined,
  overallScore: number
): string {
  let response = `📊 **${category.toUpperCase()} Updated**\n\n`;
  response += `**Satisfaction:** ${satisfaction}/10\n`;
  if (focus) {
    response += `**Focus:** ${focus}\n`;
  }
  response += `**Overall Life Score:** ${overallScore}/10\n\n`;

  if (satisfaction <= 3) {
    response += `This area needs attention. Want to set some goals to transform it?`;
  } else if (satisfaction <= 6) {
    response += `Room for improvement here. What would make it a 10?`;
  } else {
    response += `Great score! What's working well that we can maintain?`;
  }

  return response;
}

export function formatGoalIdeas(category: GoalCategory): string {
  const templates = GOAL_TEMPLATES[category];

  let response = `💡 **Goal Ideas for ${category.toUpperCase()}**\n\n`;
  response += `**Example Goals:**\n`;
  templates.examples.forEach((ex) => {
    response += `• ${ex}\n`;
  });
  response += `\n**Questions to Consider:**\n`;
  templates.questions.forEach((q) => {
    response += `• ${q}\n`;
  });
  response += `\nWhat resonates with you?`;
  return response;
}

export function formatQuarterlyReview(userGoals: Goal[], portfolio: LifePortfolio): string {
  const completed = userGoals.filter((g) => g.status === 'completed');
  const inProgress = userGoals.filter((g) => g.status === 'in-progress' || g.status === 'on-track');
  const atRisk = userGoals.filter((g) => g.status === 'at-risk');

  let response = `📅 **QUARTERLY REVIEW**\n\n`;

  response += `🎉 **WINS (${completed.length} completed)**\n`;
  if (completed.length > 0) {
    completed.forEach((g) => {
      response += `✅ ${g.title}\n`;
    });
  } else {
    response += `No completed goals this quarter - that's okay! Progress counts.\n`;
  }
  response += '\n';

  response += `🔄 **IN PROGRESS (${inProgress.length})**\n`;
  inProgress.forEach((g) => {
    response += `• ${g.title} (${g.progressPercent}%)\n`;
  });
  response += '\n';

  if (atRisk.length > 0) {
    response += `⚠️ **NEEDS ATTENTION (${atRisk.length})**\n`;
    atRisk.forEach((g) => {
      response += `• ${g.title} (${g.progressPercent}%)\n`;
    });
    response += '\n';
  }

  const lowCategories = Object.values(portfolio.categories).filter((c) => c.satisfaction <= 5);
  if (lowCategories.length > 0) {
    response += `🎯 **FOCUS AREAS**\n`;
    lowCategories.forEach((c) => {
      response += `• ${c.category}: ${c.satisfaction}/10\n`;
    });
    response += '\n';
  }

  response += `---\n`;
  response += `**Questions for Reflection:**\n`;
  response += `1. What am I most proud of this quarter?\n`;
  response += `2. What obstacle kept coming up?\n`;
  response += `3. What do I want to focus on next quarter?\n`;

  return response;
}

export function formatReflectionAdded(
  goal: Goal,
  type: GoalReflection['type'],
  content: string
): string {
  let response = `${REFLECTION_EMOJI[type]} **Reflection Added to "${goal.title}"**\n\n`;
  response += `**Type:** ${type}\n`;
  response += `**Note:** ${content}\n\n`;
  response += `Total reflections for this goal: ${goal.reflections.length}`;
  return response;
}
