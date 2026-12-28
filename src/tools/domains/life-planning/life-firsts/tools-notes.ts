/**
 * Life's Firsts Tracker — Notes, Tips & Countdown Tool Builders.
 *
 * @module tools/domains/life-planning/life-firsts/tools-notes
 */

import { z } from 'zod';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import { sanitizePlainText } from '../../../validation.js';
import type { LivekitToolFactory } from '../life-firsts-tracker.js';
import { addMilestoneMemory, getUserMilestones } from './store.js';
import { MILESTONE_TEMPLATES } from './templates-extended.js';
import { CATEGORY_VALUES, type LifeFirstsClock, type LifeFirstsTool } from './tools-core.js';
import { getDaysUntil, MAX_NOTES_LENGTH } from './types.js';

export interface NotesAndTipsLifeFirstsTools {
  addMilestoneNote: LifeFirstsTool;
  getMilestoneTips: LifeFirstsTool;
  getMilestoneCountdown: LifeFirstsTool;
}

function buildAddMilestoneNoteTool(tool: LivekitToolFactory): LifeFirstsTool {
  return tool({
    description: getToolDescription('addMilestoneNote'),
    parameters: z.object({
      milestoneName: z.string().describe('Name of the milestone'),
      noteType: z
        .enum(['note', 'highlight', 'lesson-learned', 'thank-you'])
        .describe('Type of note'),
      content: z.string().describe('The note content'),
      userId: z.string().optional().default('default').describe('User identifier'),
    }),
    execute: async ({ milestoneName, noteType, content, userId }) => {
      const sanitizedContent = sanitizePlainText(content, MAX_NOTES_LENGTH);
      if (sanitizedContent.length < 2) {
        return 'Note content must be at least 2 characters.';
      }
      const userMilestoneList = await getUserMilestones(userId);
      const milestone = userMilestoneList.find((m) =>
        m.name.toLowerCase().includes(milestoneName.toLowerCase())
      );
      if (!milestone) {
        return `Couldn't find a milestone matching "${milestoneName}".`;
      }
      addMilestoneMemory(milestone.id, noteType, sanitizedContent);
      const typeEmoji = {
        note: '📝',
        highlight: '✨',
        'lesson-learned': '💡',
        'thank-you': '💝',
      }[noteType];
      return `${typeEmoji} Memory saved for "${milestone.name}"!\n\nThese moments matter. I'll keep track of them for you.`;
    },
  });
}

function buildGetMilestoneTipsTool(tool: LivekitToolFactory): LifeFirstsTool {
  return tool({
    description: getToolDescription('getMilestoneTips'),
    parameters: z.object({
      category: z.enum(CATEGORY_VALUES).describe('Type of milestone'),
    }),
    execute: async ({ category }) => {
      await Promise.resolve();
      const template = MILESTONE_TEMPLATES[category];
      let response = `💡 **${template.name} Planning Tips**\n\n`;
      response += `**Timeline:** Typically ${template.typicalTimeline}\n`;
      response += `**Budget Range:** $${template.budgetRange.low.toLocaleString()} - $${template.budgetRange.high.toLocaleString()}\n\n`;
      response += `**Expert Tips:**\n`;
      template.tips.forEach((tip, index) => {
        response += `${index + 1}. ${tip}\n`;
      });
      response += `\n**Key Steps:**\n`;
      for (const item of template.defaultChecklist.slice(0, 5)) {
        response += `• ${item.task}\n`;
      }
      return response;
    },
  });
}

function buildGetMilestoneCountdownTool(
  tool: LivekitToolFactory,
  formatDate: (date: Date) => string
): LifeFirstsTool {
  return tool({
    description: getToolDescription('getMilestoneCountdown'),
    parameters: z.object({
      milestoneName: z
        .string()
        .optional()
        .describe('Specific milestone name, or leave empty for all'),
      userId: z.string().optional().default('default').describe('User identifier'),
    }),
    execute: async ({ milestoneName, userId }) => {
      let userMilestoneList = await getUserMilestones(userId);
      if (milestoneName !== undefined && milestoneName !== '') {
        userMilestoneList = userMilestoneList.filter((m) =>
          m.name.toLowerCase().includes(milestoneName.toLowerCase())
        );
      }
      const upcoming = userMilestoneList
        .filter((m): m is typeof m & { targetDate: Date } =>
          Boolean(m.targetDate && m.status !== 'completed')
        )
        .sort((a, b) => a.targetDate.getTime() - b.targetDate.getTime());

      if (upcoming.length === 0) {
        return `No upcoming milestones with dates set. Want to set a target date for something?`;
      }
      let response = `⏰ **Milestone Countdown**\n\n`;
      for (const milestone of upcoming) {
        const daysUntil = getDaysUntil(milestone.targetDate);
        const completedTasks = milestone.checklist.filter((t) => t.completed).length;
        const totalTasks = milestone.checklist.length;
        let urgencyEmoji = '🟢';
        if (daysUntil < 30) urgencyEmoji = '🟡';
        if (daysUntil < 14) urgencyEmoji = '🟠';
        if (daysUntil < 7) urgencyEmoji = '🔴';
        response += `${urgencyEmoji} **${milestone.name}**\n`;
        response += `📅 ${formatDate(milestone.targetDate)} — **${daysUntil} days**\n`;
        response += `📊 ${completedTasks}/${totalTasks} tasks complete\n`;
        const incompleteTasks = milestone.checklist.filter((t) => !t.completed);
        if (incompleteTasks.length > 0 && daysUntil < 30) {
          response += `⚡ Priority: ${incompleteTasks[0].task}\n`;
        }
        response += `\n`;
      }
      return response;
    },
  });
}

export function buildNotesAndTipsLifeFirstsTools(
  tool: LivekitToolFactory,
  clock: LifeFirstsClock
): NotesAndTipsLifeFirstsTools {
  return {
    addMilestoneNote: buildAddMilestoneNoteTool(tool),
    getMilestoneTips: buildGetMilestoneTipsTool(tool),
    getMilestoneCountdown: buildGetMilestoneCountdownTool(tool, clock.formatDate),
  };
}
