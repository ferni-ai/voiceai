/**
 * After-call data: what Ferni kept from the call that just ended, and one next step.
 *
 * Uses only real data:
 * - interactive facts from GET /api/memories/from-call?since=<ms> (MEMORY_VIEW=on),
 *   each editable ("Not quite") and forgettable ("Forget")
 * - memories from GET /api/cognitive/memories learned at or after the call started
 * - insights the agent sent during the call (conversation tracker)
 * - commitments from GET /api/commitments created at or after the call started
 *
 * When nothing qualifies the lists come back empty and the card shows its
 * fallback copy. Nothing here is ever made up.
 *
 * @module ui/after-call/after-call-data
 */

import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import {
  fetchCallRemembered,
  formatRememberedSentence,
  type RememberedCallItem,
} from './call-remembered.js';

const log = createLogger('AfterCallData');

/** At most this many remembered items on the card. */
export const MAX_REMEMBERED = 3;

export interface AfterCallData {
  /** Read-only remembered lines (cognitive memories / insights) when no editable facts cover them. */
  remembered: string[];
  /** Editable/forgettable facts from GET /api/memories/from-call (iOS RememberCard parity). */
  rememberedFacts?: RememberedCallItem[];
  /** True when /api/memories/from-call succeeded with 0 items and should be re-polled once while extraction settles. */
  shouldPollFacts?: boolean;
  /** A commitment made during this call, if any. */
  nextStep: string | null;
  /** Server ID of the commitment in `nextStep`, when available for Mark done / Let go actions. */
  nextStepId?: string | null;
}

interface CognitiveMemory {
  content?: unknown;
  learnedAt?: unknown;
}

interface CommitmentItem {
  id?: unknown;
  description?: unknown;
  createdAt?: unknown;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Memories whose learnedAt is a real time at or after the call start. */
export function memoriesFromCall(memories: unknown, callStartedAt: number): string[] {
  if (!Array.isArray(memories)) return [];
  return (memories as CognitiveMemory[])
    .filter((m) => isNonEmptyString(m.content) && isNonEmptyString(m.learnedAt))
    .map((m) => ({ content: (m.content as string).trim(), at: Date.parse(m.learnedAt as string) }))
    .filter((m) => Number.isFinite(m.at) && m.at >= callStartedAt)
    .sort((a, b) => b.at - a.at)
    .map((m) => m.content);
}

/** The newest commitment created at or after the call start (description + optional id). */
export function commitmentDetailFromCall(
  items: unknown,
  callStartedAt: number
): { id: string | null; description: string } | null {
  if (!Array.isArray(items)) return null;
  const fromCall = (items as CommitmentItem[])
    .filter(
      (c) =>
        isNonEmptyString(c.description) &&
        typeof c.createdAt === 'number' &&
        c.createdAt >= callStartedAt
    )
    .sort((a, b) => (b.createdAt as number) - (a.createdAt as number));
  const newest = fromCall[0];
  if (!newest) return null;
  return {
    id: isNonEmptyString(newest.id) ? newest.id.trim() : null,
    description: (newest.description as string).trim(),
  };
}

/** The newest commitment created at or after the call start. */
export function commitmentFromCall(items: unknown, callStartedAt: number): string | null {
  return commitmentDetailFromCall(items, callStartedAt)?.description ?? null;
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Load the card's data. Without a known call start nothing can be tied to
 * this call, so the result is empty and the card shows its fallback.
 */
export async function loadAfterCallData(
  callStartedAt: number | null,
  callInsights: string[] = []
): Promise<AfterCallData> {
  if (callStartedAt === null || !Number.isFinite(callStartedAt)) {
    return { remembered: [], nextStep: null };
  }

  const [fromCallRes, memoriesRes, commitmentsRes] = await Promise.all([
    fetchCallRemembered(callStartedAt),
    apiGet<{ memories?: unknown }>('/api/cognitive/memories').catch((error: unknown) => {
      log.warn('After-call memories fetch failed', { error: String(error) });
      return null;
    }),
    apiGet<{ items?: unknown }>('/api/commitments', {
      status: 'active',
      limit: '10',
      fresh: '1',
    }).catch(
      (error: unknown) => {
        log.warn('After-call commitments fetch failed', { error: String(error) });
        return null;
      }
    ),
  ]);

  const rememberedFacts = fromCallRes.status === 'ok' ? fromCallRes.items : [];
  const shouldPollFacts = fromCallRes.status === 'ok' && rememberedFacts.length === 0;

  const saved = memoriesRes?.ok ? memoriesFromCall(memoriesRes.data?.memories, callStartedAt) : [];
  const insights = callInsights.filter(isNonEmptyString).map((s) => s.trim());
  const nextStepDetail = commitmentsRes?.ok
    ? commitmentDetailFromCall(commitmentsRes.data?.items, callStartedAt)
    : null;
  const nextStep = nextStepDetail?.description ?? null;
  const nextStepId = nextStepDetail?.id ?? null;

  const nextKey = nextStep?.toLowerCase();
  const factKeys = new Set<string>();
  for (const fact of rememberedFacts) {
    factKeys.add(fact.detail.toLowerCase());
    factKeys.add(formatRememberedSentence(fact).toLowerCase());
  }

  const remainingSlots = Math.max(0, MAX_REMEMBERED - rememberedFacts.length);
  // When /api/memories/from-call returned editable facts, avoid duplicating the same facts
  // as read-only /api/cognitive/memories rows; only fill spare slots with distinct insights.
  const fallbackSource = rememberedFacts.length > 0 ? insights : [...saved, ...insights];
  const remembered = dedupe(fallbackSource)
    .filter((item) => {
      const lower = item.toLowerCase();
      return lower !== nextKey && !factKeys.has(lower);
    })
    .slice(0, remainingSlots);

  return {
    remembered,
    ...(rememberedFacts.length > 0 && { rememberedFacts }),
    ...(shouldPollFacts && { shouldPollFacts: true }),
    nextStep,
    ...(nextStepId && { nextStepId }),
  };
}
