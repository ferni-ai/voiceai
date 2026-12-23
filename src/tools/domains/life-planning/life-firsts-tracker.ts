/**
 * Life's Firsts Tracker - Jordan's Core Milestone System
 *
 * Composes focused sub-domain modules for milestone templates, persistence,
 * and LiveKit tool definitions while keeping submodules vendor-free.
 *
 * @module tools/domains/life-planning/life-firsts-tracker
 */

import { llm } from '@livekit/agents';
import { milestoneStore } from './life-firsts/store.js';
import {
  buildCoreLifeFirstsTools,
  type CoreLifeFirstsTools,
  type LifeFirstsClock,
} from './life-firsts/tools-core.js';
import {
  buildNotesAndTipsLifeFirstsTools,
  type NotesAndTipsLifeFirstsTools,
} from './life-firsts/tools-notes.js';
import type { LifeMilestone } from './life-firsts/types.js';

export { addMilestoneMemory, createMilestone, getUserMilestones } from './life-firsts/store.js';
export { MILESTONE_TEMPLATES } from './life-firsts/templates-extended.js';
export type { LifeMilestone, MilestoneCategory } from './life-firsts/types.js';

export type LivekitToolFactory = typeof llm.tool;

export function getMilestone(id: string): LifeMilestone | undefined {
  return milestoneStore.getMilestone(id);
}

export function updateMilestoneChecklist(
  milestoneId: string,
  taskId: string,
  completed: boolean
): LifeMilestone | undefined {
  return milestoneStore.updateMilestoneChecklist(milestoneId, taskId, completed);
}

export function createLifeFirstsTools(): CoreLifeFirstsTools & NotesAndTipsLifeFirstsTools {
  const clock: LifeFirstsClock = {
    now: () => new Date(),
    formatDate: (date: Date) =>
      date.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
  };
  return {
    ...buildCoreLifeFirstsTools(llm.tool, clock),
    ...buildNotesAndTipsLifeFirstsTools(llm.tool, clock),
  };
}

export default createLifeFirstsTools;
