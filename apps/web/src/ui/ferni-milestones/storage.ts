/**
 * Ferni Milestones Local Persistence
 *
 * @module ferni-milestones/storage
 */

import { readRenamedKey } from '../../config/storage-keys.js';
import { MILESTONES } from './definitions.js';
import type { Milestone, MilestoneProgress } from './types.js';

const STORAGE_KEY = 'ferni-milestones';
const OUTREACH_MIGRATION_KEY = 'ferni-milestone-outreach-migrated-at';

interface SavedMilestoneEntry {
  id: string;
  celebrated: boolean;
  celebratedAt?: number;
  outreachDone?: boolean;
  progress?: number;
}

interface SavedMilestonesPayload {
  milestones?: SavedMilestoneEntry[];
  progress?: Partial<Omit<MilestoneProgress, 'personasUsed' | 'easterEggsFound' | 'themesUsed'>> & {
    personasUsed?: string[];
    easterEggsFound?: string[];
    themesUsed?: string[];
  };
}

export function saveMilestoneState(milestones: Milestone[], progress: MilestoneProgress): void {
  try {
    // Convert Sets to arrays for JSON
    const saveData = {
      milestones: milestones.map((m) => ({
        id: m.id,
        celebrated: m.celebrated,
        celebratedAt: m.celebratedAt,
        outreachDone: m.outreachDone,
        progress: m.progress,
      })),
      progress: {
        ...progress,
        personasUsed: Array.from(progress.personasUsed),
        easterEggsFound: Array.from(progress.easterEggsFound),
        themesUsed: Array.from(progress.themesUsed),
      },
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(saveData));
  } catch {
    // Storage unavailable
  }
}

export function loadMilestoneState(initialProgress: MilestoneProgress): {
  milestones: Milestone[];
  progress: MilestoneProgress;
} {
  const milestones = MILESTONES.map((m) => ({ ...m }));
  let progress = initialProgress;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const data = JSON.parse(saved) as SavedMilestonesPayload;

      if (data.milestones) {
        for (const savedMilestone of data.milestones) {
          const milestone = milestones.find((m) => m.id === savedMilestone.id);
          if (milestone) {
            milestone.celebrated = savedMilestone.celebrated;
            milestone.celebratedAt = savedMilestone.celebratedAt;
            milestone.outreachDone = savedMilestone.outreachDone;
            milestone.progress = savedMilestone.progress;
          }
        }
      }

      if (data.progress) {
        progress = {
          ...progress,
          ...data.progress,
          personasUsed: new Set(data.progress.personasUsed ?? []),
          easterEggsFound: new Set(data.progress.easterEggsFound ?? []),
          themesUsed: new Set(data.progress.themesUsed ?? []),
        };
      }
    }
    // One-time: ones celebrated before server-confirmed outreach count as sent; later ones retry
    if (!readRenamedKey(OUTREACH_MIGRATION_KEY)) {
      for (const m of milestones) if (m.celebrated) m.outreachDone = true;
      localStorage.setItem(OUTREACH_MIGRATION_KEY, new Date().toISOString());
      saveMilestoneState(milestones, progress);
    }
  } catch {
    // Storage unavailable or corrupted
  }

  return { milestones, progress };
}

export function clearMilestoneStorage(): void {
  localStorage.removeItem(STORAGE_KEY);
}
