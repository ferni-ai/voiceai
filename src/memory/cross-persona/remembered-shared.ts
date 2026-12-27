/**
 * Shared-memory and cross-persona insight forget filter (#3995) behind
 * FORGET_EVERY_READER=on (off by default): fails closed when forgotten topics
 * are unreadable and leaves behavior unchanged while the flag is off.
 *
 * @module memory/cross-persona/remembered-shared
 */

import { forgottenPassageCheck, remembered } from '../recall/forget-every-reader.js';
import type { CrossPersonaInsight, SharedMemory } from './shared-memory-api.js';

const LABELS = new Set(['id', 'userId', 'category', 'capturedBy', 'fromPersona', 'priority']);

function itemText(value: unknown, key = '', depth = 0): string {
  if (typeof value === 'string') return LABELS.has(key) ? '' : value;
  if (depth > 4 || !value || typeof value !== 'object' || value instanceof Date) return '';
  if (Array.isArray(value)) return value.map((v) => itemText(v, key, depth + 1)).join(' ');
  return Object.entries(value)
    .map(([k, v]) => itemText(v, k, depth + 1))
    .join(' ');
}

export async function rememberedSharedMemories(
  userId: string,
  memories: SharedMemory[]
): Promise<SharedMemory[]> {
  if (memories.length === 0) return memories;
  return remembered(memories, await forgottenPassageCheck(userId, 'shared-memory'), (m) =>
    itemText(m)
  );
}

export async function rememberedSharedInsights(
  userId: string,
  insights: CrossPersonaInsight[]
): Promise<CrossPersonaInsight[]> {
  if (insights.length === 0) return insights;
  return remembered(insights, await forgottenPassageCheck(userId, 'shared-insights'), (i) =>
    itemText(i)
  );
}
