/**
 * Goal Context Enrichment Queries
 *
 * Read-only query helpers used by simple-utilities and goal-management to
 * surface active goals, upcoming milestones, and date-adjacent deadlines.
 *
 * @module tools/domains/life-planning/goals/goal-enrichment
 */

import type { Goal, GoalCategory } from './goal-types.js';

function filterActiveGoals(goals: Iterable<Goal>, userId: string): Goal[] {
  const active: Goal[] = [];
  for (const g of goals) {
    if (
      g.userId === userId &&
      (g.status === 'in-progress' || g.status === 'on-track' || g.status === 'not-started')
    ) {
      active.push(g);
    }
  }
  return active;
}

export function queryActiveGoals(
  goals: Iterable<Goal>,
  userId: string
): Array<{
  id: string;
  name: string;
  category: GoalCategory;
  targetDate?: Date;
  status: string;
}> {
  return filterActiveGoals(goals, userId).map((g) => ({
    id: g.id,
    name: g.title,
    category: g.category,
    targetDate: g.targetDate,
    status: g.status,
  }));
}

export function queryUpcomingMilestones(
  goals: Iterable<Goal>,
  userId: string,
  now: Date,
  withinDays = 90
): Array<{
  name: string;
  targetDate: Date;
  goalId: string;
  goalName: string;
  category: GoalCategory;
}> {
  const cutoff = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000);
  const milestones: Array<{
    name: string;
    targetDate: Date;
    goalId: string;
    goalName: string;
    category: GoalCategory;
  }> = [];

  for (const goal of filterActiveGoals(goals, userId)) {
    for (const milestone of goal.milestones) {
      if (milestone.targetDate && !milestone.completed) {
        const date = new Date(milestone.targetDate);
        if (date >= now && date <= cutoff) {
          milestones.push({
            name: milestone.title,
            targetDate: date,
            goalId: goal.id,
            goalName: goal.title,
            category: goal.category,
          });
        }
      }
    }
  }

  return milestones.sort((a, b) => a.targetDate.getTime() - b.targetDate.getTime());
}

export function queryEventsNearDate(
  goals: Iterable<Goal>,
  userId: string,
  targetDate: Date,
  windowDays = 7
): Array<{
  name: string;
  date: Date;
  type: 'goal_deadline' | 'milestone';
  daysFromTarget: number;
}> {
  const events: Array<{
    name: string;
    date: Date;
    type: 'goal_deadline' | 'milestone';
    daysFromTarget: number;
  }> = [];

  for (const goal of filterActiveGoals(goals, userId)) {
    if (goal.targetDate) {
      const daysDiff = Math.round(
        (goal.targetDate.getTime() - targetDate.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (Math.abs(daysDiff) <= windowDays) {
        events.push({
          name: goal.title,
          date: goal.targetDate,
          type: 'goal_deadline',
          daysFromTarget: daysDiff,
        });
      }
    }

    for (const milestone of goal.milestones) {
      if (milestone.targetDate && !milestone.completed) {
        const milestoneDate = new Date(milestone.targetDate);
        const daysDiff = Math.round(
          (milestoneDate.getTime() - targetDate.getTime()) / (1000 * 60 * 60 * 24)
        );
        if (Math.abs(daysDiff) <= windowDays) {
          events.push({
            name: `${milestone.title} (${goal.title})`,
            date: milestoneDate,
            type: 'milestone',
            daysFromTarget: daysDiff,
          });
        }
      }
    }
  }

  return events.sort((a, b) => Math.abs(a.daysFromTarget) - Math.abs(b.daysFromTarget));
}
