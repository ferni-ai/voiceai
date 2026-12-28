/**
 * Cross-persona teammate notes less any about a topic the caller asked Ferni to
 * forget (#3995), with FORGET_EVERY_READER on (off by default); with it off,
 * every note surfaces as before.
 *
 * Mirrors remembered-insights.ts / remembered-loops.ts: async readers check
 * `forgottenPassageCheck` (failing closed when the forget list is unreadable),
 * and synchronous cache getters apply the in-process forget list so a mid-call
 * forget takes effect immediately without leaking forgotten topics through
 * teammate notes or handoff briefings.
 *
 * @module services/cross-persona/remembered-team-insights
 */

import {
  aboutForgotten,
  forgetEveryReaderEnabled,
  forgottenInProcess,
  forgottenPassageCheck,
  remembered,
} from '../../memory/index.js';
import type { CrossPersonaInsight } from './cross-persona-insights.js';

/** Labels and ids on a teammate note that are never the caller's words. */
const LABELS = new Set(['id', 'source', 'target', 'priority', 'category']);

/** Every string in a teammate note except its structural labels, up to 4 levels deep. */
function teamNoteText(value: unknown, key = '', depth = 0): string {
  if (typeof value === 'string') return LABELS.has(key) ? '' : value;
  if (depth > 4 || !value || typeof value !== 'object' || value instanceof Date) return '';
  if (Array.isArray(value)) return value.map((v) => teamNoteText(v, key, depth + 1)).join(' ');
  return Object.entries(value)
    .map(([k, v]) => teamNoteText(v, k, depth + 1))
    .join(' ');
}

/**
 * Async filter for teammate notes (fails closed when FORGET_EVERY_READER=on
 * and the caller's forgotten topics cannot be read).
 */
export async function rememberedTeamInsights(
  userId: string,
  insights: CrossPersonaInsight[]
): Promise<CrossPersonaInsight[]> {
  if (insights.length === 0) return insights;
  return remembered(insights, await forgottenPassageCheck(userId, 'team-insights'), (i) =>
    teamNoteText(i)
  );
}

/**
 * Synchronous filter for in-process cached teammate notes when
 * FORGET_EVERY_READER=on: removes notes matching topics forgotten in this
 * process immediately.
 */
export function filterTeamInsightsInProcess(
  userId: string,
  insights: CrossPersonaInsight[]
): CrossPersonaInsight[] {
  if (insights.length === 0 || !forgetEveryReaderEnabled()) return insights;
  const topics = forgottenInProcess(userId);
  if (topics.length === 0) return insights;
  return insights.filter((i) => !aboutForgotten(teamNoteText(i), topics));
}
