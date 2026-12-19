/**
 * Life's Firsts Tracker — Domain Types & Validation Helpers.
 *
 * @module tools/domains/life-planning/life-firsts/types
 */

import { isValidAmount, parseAmount, sanitizePlainText } from '../../../validation.js';

const MAX_NAME_LENGTH = 200;
export const MAX_NOTES_LENGTH = 5000;
const MAX_BUDGET = 10_000_000;

export type MilestoneCategory =
  | 'first-home'
  | 'first-baby'
  | 'wedding'
  | 'engagement'
  | 'graduation'
  | 'milestone-birthday'
  | 'retirement'
  | 'first-job'
  | 'first-car'
  | 'first-pet'
  | 'first-solo-trip'
  | 'college-sendoff'
  | 'coming-of-age'
  | 'anniversary'
  | 'memorial'
  | 'other';

export type CulturalCelebration =
  | 'quinceanera'
  | 'bar-mitzvah'
  | 'bat-mitzvah'
  | 'sweet-sixteen'
  | 'debutante'
  | 'first-communion'
  | 'confirmation'
  | 'graduation-party'
  | 'housewarming'
  | 'baby-shower'
  | 'bridal-shower'
  | 'bachelor-party'
  | 'bachelorette-party'
  | 'engagement-party'
  | 'rehearsal-dinner'
  | 'retirement-party'
  | 'other';

interface MilestoneChecklistItem {
  id: string;
  task: string;
  category: string;
  dueDate?: Date;
  completed: boolean;
  notes?: string;
}

export interface MilestoneMemory {
  id: string;
  type: 'note' | 'highlight' | 'lesson-learned' | 'thank-you';
  content: string;
  createdAt: Date;
}

export interface LifeMilestone {
  id: string;
  userId: string;
  category: MilestoneCategory;
  culturalType?: CulturalCelebration;
  name: string;
  description: string;
  targetDate?: Date;
  completedDate?: Date;
  status: 'planning' | 'upcoming' | 'in-progress' | 'completed' | 'celebrated';
  budget?: number;
  spent?: number;
  guestCount?: number;
  location?: string;
  checklist: MilestoneChecklistItem[];
  notes: string[];
  memories: MilestoneMemory[];
  relatedEvents: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface MilestoneTemplate {
  name: string;
  description: string;
  defaultChecklist: Array<Omit<MilestoneChecklistItem, 'id'>>;
  tips: string[];
  typicalTimeline: string;
  budgetRange: { low: number; mid: number; high: number };
}

export function validateMilestoneName(name: unknown): {
  valid: boolean;
  sanitized?: string;
  error?: string;
} {
  if (typeof name !== 'string' || name.length === 0) {
    return { valid: false, error: 'Milestone name is required' };
  }
  const sanitized = sanitizePlainText(name, MAX_NAME_LENGTH);
  if (sanitized.length < 2) {
    return { valid: false, error: 'Milestone name must be at least 2 characters' };
  }
  return { valid: true, sanitized };
}

export function validateBudget(budget: unknown): {
  valid: boolean;
  sanitized?: number;
  error?: string;
} {
  if (budget === undefined || budget === null) {
    return { valid: true };
  }
  const parsed = parseAmount(budget as string | number);
  if (parsed === null || !isValidAmount(parsed, 0, MAX_BUDGET)) {
    return {
      valid: false,
      error: `Invalid budget: must be between $0 and $${MAX_BUDGET.toLocaleString()}`,
    };
  }
  return { valid: true, sanitized: parsed };
}

export function getDaysUntil(date: Date): number {
  return Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}
