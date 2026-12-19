/**
 * Life's Firsts Tracker — Create, View & Update Tool Builders.
 *
 * @module tools/domains/life-planning/life-firsts/tools-core
 */

import { z } from 'zod';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { LivekitToolFactory } from '../life-firsts-tracker.js';
import { createMilestone, getUserMilestones, saveUpdatedMilestone } from './store.js';
import { MILESTONE_TEMPLATES } from './templates-extended.js';
import { getDaysUntil } from './types.js';

export type LifeFirstsTool = ReturnType<LivekitToolFactory>;

export interface LifeFirstsClock {
  now: () => Date;
  formatDate: (date: Date) => string;
}

export interface CoreLifeFirstsTools {
  createLifeMilestone: LifeFirstsTool;
  viewLifeMilestones: LifeFirstsTool;
  updateMilestoneTask: LifeFirstsTool;
}

export const CATEGORY_VALUES = [
  'first-home',
  'first-baby',
  'wedding',
  'engagement',
  'graduation',
  'milestone-birthday',
  'retirement',
  'first-job',
  'first-car',
  'first-pet',
  'first-solo-trip',
  'college-sendoff',
  'coming-of-age',
  'anniversary',
  'memorial',
  'other',
] as const;

const CULTURAL_VALUES = [
  'quinceanera',
  'bar-mitzvah',
  'bat-mitzvah',
  'sweet-sixteen',
  'debutante',
  'first-communion',
  'confirmation',
  'graduation-party',
  'housewarming',
  'baby-shower',
  'bridal-shower',
  'bachelor-party',
  'bachelorette-party',
  'engagement-party',
  'rehearsal-dinner',
  'retirement-party',
  'other',
] as const;

function buildCreateLifeMilestoneTool(
  tool: LivekitToolFactory,
  formatDate: (date: Date) => string
): LifeFirstsTool {
  return tool({
    description: getToolDescription('createLifeMilestone'),
    parameters: z.object({
      category: z.enum(CATEGORY_VALUES).describe('Type of milestone'),
      name: z
        .string()
        .describe('Personalized name (e.g., "Our Wedding", "Emma\'s First Birthday")'),
      targetDate: z.string().optional().describe('When is this happening? (e.g., "June 15, 2025")'),
      budget: z.number().optional().describe('Total budget for this milestone'),
      culturalType: z
        .enum(CULTURAL_VALUES)
        .optional()
        .describe('Cultural celebration type if applicable'),
      userId: z.string().optional().default('default').describe('User identifier'),
    }),
    execute: async ({ category, name, targetDate, budget, culturalType, userId }) => {
      const parsedDate =
        targetDate !== undefined && targetDate !== '' ? new Date(targetDate) : undefined;
      const milestone = await createMilestone(
        userId,
        category,
        name,
        parsedDate,
        budget,
        culturalType
      );
      const template = MILESTONE_TEMPLATES[category];

      let response = `🎉 **Life Milestone Created: ${name}**\n\n`;
      if (parsedDate) {
        const daysUntil = getDaysUntil(parsedDate);
        response += `📅 **Target Date:** ${formatDate(parsedDate)} (${daysUntil} days away)\n`;
      }
      if (budget !== undefined && budget > 0) {
        response += `💰 **Budget:** $${budget.toLocaleString()}\n`;
      }
      response += `\n**What This Involves:**\n${template.description}\n\n`;
      response += `**Typical Timeline:** ${template.typicalTimeline}\n\n`;
      response += `**Your Checklist (${milestone.checklist.length} items):**\n`;
      for (const task of milestone.checklist.slice(0, 5)) {
        response += `☐ ${task.task}\n`;
      }
      if (milestone.checklist.length > 5) {
        response += `... and ${milestone.checklist.length - 5} more items\n`;
      }
      response += `\n**Pro Tips:**\n`;
      for (const tip of template.tips.slice(0, 3)) {
        response += `💡 ${tip}\n`;
      }
      response += `\nThis is going to be amazing! What should we tackle first?`;
      return response;
    },
  });
}

function buildViewLifeMilestonesTool(
  tool: LivekitToolFactory,
  formatDate: (date: Date) => string
): LifeFirstsTool {
  return tool({
    description: getToolDescription('viewLifeMilestones'),
    parameters: z.object({
      status: z
        .enum(['all', 'planning', 'upcoming', 'completed'])
        .optional()
        .describe('Filter by status'),
      userId: z.string().optional().default('default').describe('User identifier'),
    }),
    execute: async ({ status = 'all', userId }) => {
      let allMilestones = await getUserMilestones(userId);
      if (status !== 'all') {
        allMilestones = allMilestones.filter((m) => m.status === status);
      }
      if (allMilestones.length === 0) {
        return `No milestones found! Ready to start tracking life's firsts? What's coming up?`;
      }
      let response = `🎯 **Your Life Milestones**\n\n`;
      for (const milestone of allMilestones) {
        const completedTasks = milestone.checklist.filter((t) => t.completed).length;
        const totalTasks = milestone.checklist.length;
        const progress = Math.round((completedTasks / totalTasks) * 100);
        response += `**${milestone.name}**\n`;
        if (milestone.targetDate) {
          const daysUntil = getDaysUntil(milestone.targetDate);
          response += `📅 ${formatDate(milestone.targetDate)} (${daysUntil} days)\n`;
        }
        response += `📊 Progress: ${progress}% (${completedTasks}/${totalTasks} tasks)\n`;
        response += `Status: ${milestone.status}\n\n`;
      }
      return response;
    },
  });
}

function buildUpdateMilestoneTaskTool(tool: LivekitToolFactory, now: () => Date): LifeFirstsTool {
  return tool({
    description: getToolDescription('updateMilestoneTask'),
    parameters: z.object({
      milestoneName: z.string().describe('Name of the milestone'),
      taskDescription: z.string().describe('Description of the task to update'),
      completed: z.boolean().describe('Mark as complete (true) or incomplete (false)'),
      userId: z.string().optional().default('default').describe('User identifier'),
    }),
    execute: async ({ milestoneName, taskDescription, completed, userId }) => {
      const userMilestoneList = await getUserMilestones(userId);
      const milestone = userMilestoneList.find((m) =>
        m.name.toLowerCase().includes(milestoneName.toLowerCase())
      );
      if (!milestone) {
        return `Couldn't find a milestone matching "${milestoneName}". Your milestones: ${userMilestoneList.map((m) => m.name).join(', ')}`;
      }
      const task = milestone.checklist.find((t) =>
        t.task.toLowerCase().includes(taskDescription.toLowerCase())
      );
      if (!task) {
        return `Couldn't find that task. Available tasks:\n${milestone.checklist
          .filter((t) => !t.completed)
          .map((t) => `• ${t.task}`)
          .join('\n')}`;
      }
      task.completed = completed;
      milestone.updatedAt = now();
      saveUpdatedMilestone(milestone);

      const completedTasks = milestone.checklist.filter((t) => t.completed).length;
      const totalTasks = milestone.checklist.length;
      const progress = Math.round((completedTasks / totalTasks) * 100);
      return completed
        ? `✅ Done: "${task.task}"\n\n**Progress:** ${progress}% complete (${completedTasks}/${totalTasks} tasks)\n\nGreat progress! What's next?`
        : `Unmarked: "${task.task}"\n\n**Progress:** ${progress}% complete`;
    },
  });
}

export function buildCoreLifeFirstsTools(
  tool: LivekitToolFactory,
  clock: LifeFirstsClock
): CoreLifeFirstsTools {
  return {
    createLifeMilestone: buildCreateLifeMilestoneTool(tool, clock.formatDate),
    viewLifeMilestones: buildViewLifeMilestonesTool(tool, clock.formatDate),
    updateMilestoneTask: buildUpdateMilestoneTaskTool(tool, clock.now),
  };
}
