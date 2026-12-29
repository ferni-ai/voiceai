/**
 * Life's Firsts Tracker — Milestone Store & Persistence Operations.
 *
 * @module tools/domains/life-planning/life-firsts/store
 */

// eslint-disable-next-line no-restricted-imports -- moved from life-firsts-tracker.ts entrypoint
import { syncMilestoneToCalendar } from '../../../../services/calendar/calendar-bridge.js';
// eslint-disable-next-line no-restricted-imports -- moved from life-firsts-tracker.ts entrypoint
import {
  getLifeDataStore,
  type LifeMilestone as StoredMilestone,
} from '../../../../services/stores/life-data-store.js';
import { generateId, getLogger } from '../../../utils/tool-helpers.js';
import { MILESTONE_TEMPLATES } from './templates-extended.js';
import {
  validateBudget,
  validateMilestoneName,
  type CulturalCelebration,
  type LifeMilestone,
  type MilestoneCategory,
  type MilestoneMemory,
} from './types.js';

const milestones = new Map<string, LifeMilestone>();
const userMilestones = new Map<string, string[]>();

// eslint-disable-next-line max-params -- preserves public createMilestone signature
export async function createMilestone(
  userId: string,
  category: MilestoneCategory,
  name: string,
  targetDate?: Date,
  budget?: number,
  culturalType?: CulturalCelebration
): Promise<LifeMilestone> {
  const nameValidation = validateMilestoneName(name);
  if (!nameValidation.valid || nameValidation.sanitized === undefined) {
    throw new Error(nameValidation.error ?? 'Invalid milestone name');
  }

  const budgetValidation = validateBudget(budget);
  if (!budgetValidation.valid) {
    throw new Error(budgetValidation.error ?? 'Invalid budget');
  }

  const sanitizedName = nameValidation.sanitized;
  const sanitizedBudget = budgetValidation.sanitized;
  const template = MILESTONE_TEMPLATES[category];
  const id = generateId('milestone');

  const milestone: LifeMilestone = {
    id,
    userId,
    category,
    culturalType,
    name: sanitizedName,
    description: template.description,
    targetDate,
    status: 'planning',
    budget: sanitizedBudget,
    checklist: template.defaultChecklist.map((item, index) => ({
      ...item,
      id: `check_${index}`,
    })),
    notes: [],
    memories: [],
    relatedEvents: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  milestones.set(id, milestone);
  const userMilestoneList = userMilestones.get(userId) ?? [];
  userMilestoneList.push(id);
  userMilestones.set(userId, userMilestoneList);

  try {
    const store = getLifeDataStore();
    await store.saveMilestone(userId, milestone as unknown as StoredMilestone);
  } catch (error) {
    getLogger().warn({ error, milestoneId: id }, 'Failed to persist milestone to store');
  }

  if (targetDate) {
    try {
      await syncMilestoneToCalendar(userId, id, sanitizedName, targetDate, {
        description: template.description,
        category,
        culturalType,
      });
    } catch (calendarError) {
      getLogger().warn(
        { error: calendarError, milestoneId: id },
        'Failed to sync milestone to calendar'
      );
    }
  }

  getLogger().info({ milestoneId: id, category, name }, 'Life milestone created');
  return milestone;
}

function getMilestone(id: string): LifeMilestone | undefined {
  return milestones.get(id);
}

export async function getUserMilestones(userId: string): Promise<LifeMilestone[]> {
  const cachedIds = userMilestones.get(userId) ?? [];
  if (cachedIds.length > 0) {
    return cachedIds
      .map((id) => milestones.get(id))
      .filter((item): item is LifeMilestone => item !== undefined);
  }

  try {
    const store = getLifeDataStore();
    const stored = await store.getMilestones(userId);
    if (stored.length > 0) {
      const ids: string[] = [];
      for (const item of stored) {
        milestones.set(item.id, item as unknown as LifeMilestone);
        ids.push(item.id);
      }
      userMilestones.set(userId, ids);
      return stored as unknown as LifeMilestone[];
    }
  } catch (error) {
    getLogger().warn({ error, userId }, 'Failed to load milestones from store');
  }

  const ids = userMilestones.get(userId) ?? [];
  return ids
    .map((id) => milestones.get(id))
    .filter((item): item is LifeMilestone => item !== undefined);
}

function updateMilestoneChecklist(
  milestoneId: string,
  taskId: string,
  completed: boolean
): LifeMilestone | undefined {
  const milestone = milestones.get(milestoneId);
  if (!milestone) return undefined;

  const task = milestone.checklist.find((t) => t.id === taskId);
  if (task) {
    task.completed = completed;
    milestone.updatedAt = new Date();
    milestones.set(milestoneId, milestone);
  }
  return milestone;
}

export const milestoneStore = {
  getMilestone,
  updateMilestoneChecklist,
};

export function saveUpdatedMilestone(milestone: LifeMilestone): void {
  milestones.set(milestone.id, milestone);
}

export function addMilestoneMemory(
  milestoneId: string,
  type: MilestoneMemory['type'],
  content: string
): LifeMilestone | undefined {
  const milestone = milestones.get(milestoneId);
  if (!milestone) return undefined;

  milestone.memories.push({
    id: `memory_${Date.now()}`,
    type,
    content,
    createdAt: new Date(),
  });
  milestone.updatedAt = new Date();
  milestones.set(milestoneId, milestone);
  return milestone;
}
