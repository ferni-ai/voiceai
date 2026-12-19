/**
 * Shared in-memory stores, Firestore sync bridges, and math helpers for
 * Predictive Personal Modeling tools.
 */

import type { GoalProgress } from '../types.js';
import {
  loadDecisions,
  loadGoalProgress,
  saveGoalProgress,
  type HabitRecord,
} from '../firestore-persistence.js';

export interface GoalRecord {
  id: string;
  name: string;
  type: string;
  startDate: Date;
  targetDate?: Date;
  currentProgress: number;
  milestones: Array<{ date: Date; progress: number }>;
  status: 'active' | 'completed' | 'abandoned';
}

export const SECTION_DIVIDER = '═══════════════════════════════════';

export const goalStore = new Map<string, GoalRecord[]>();
export const habitStore = new Map<string, HabitRecord[]>();

export function calculateGoalVelocity(
  milestones: ReadonlyArray<{ date: Date; progress: number }>
): number {
  if (milestones.length < 2) return 0;
  const sorted = [...milestones].sort((a, b) => a.date.getTime() - b.date.getTime());
  const recent = sorted.slice(-5);

  let totalVelocity = 0;
  for (let i = 1; i < recent.length; i += 1) {
    const cur = recent.at(i);
    const prev = recent.at(i - 1);
    if (cur === undefined || prev === undefined) continue;
    const daysDiff = (cur.date.getTime() - prev.date.getTime()) / (1000 * 60 * 60 * 24);
    const progressDiff = cur.progress - prev.progress;
    if (daysDiff > 0) totalVelocity += progressDiff / daysDiff;
  }
  return totalVelocity / (recent.length - 1);
}

export function predictCompletionDate(currentProgress: number, velocity: number): Date | null {
  if (velocity <= 0) return null;
  const remainingProgress = 100 - currentProgress;
  const daysToComplete = remainingProgress / velocity;
  return new Date(Date.now() + daysToComplete * 24 * 60 * 60 * 1000);
}

export function createBar(value: number): string {
  const clampedValue = Math.max(0, Math.min(100, value));
  const filled = Math.round(clampedValue / 10);
  return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

export async function syncGoalToFirestore(userId: string, goal: GoalRecord): Promise<void> {
  const payload: GoalProgress = {
    goalId: goal.id,
    userId,
    name: goal.name,
    type: goal.type,
    startDate: goal.startDate,
    targetDate: goal.targetDate,
    currentProgress: goal.currentProgress,
    milestones: goal.milestones,
    status: goal.status,
  };
  try {
    await saveGoalProgress(userId, payload);
  } catch {
    // Best-effort Firestore sync; in-memory goal tracking still succeeds
  }
}

export async function hydrateGoalsFromFirestore(userId: string): Promise<GoalRecord[]> {
  const cached = goalStore.get(userId);
  if (cached !== undefined && cached.length > 0) return cached;
  try {
    const [persisted, decisions] = await Promise.all([
      loadGoalProgress(userId),
      loadDecisions(userId),
    ]);
    if (persisted.length > 0 || decisions.length > 0) {
      const records: GoalRecord[] = persisted.map((g) => ({
        id: g.goalId,
        name: g.name,
        type: g.type,
        startDate: new Date(g.startDate),
        targetDate: g.targetDate !== undefined ? new Date(g.targetDate) : undefined,
        currentProgress: g.currentProgress,
        milestones: g.milestones.map((m) => ({ date: new Date(m.date), progress: m.progress })),
        status: g.status,
      }));
      if (records.length > 0) goalStore.set(userId, records);
      return records;
    }
  } catch {
    // Fallback to in-memory goals when Firestore is unavailable
  }
  return cached ?? [];
}
