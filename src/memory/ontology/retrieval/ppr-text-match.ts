/**
 * Fast token matching and cue-trigger evaluation helpers for `ppr-graph-builder.ts`.
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ppr-text-match
 */

import type { EgoSnapshotEntity, EgoSnapshotHyperedge } from './ego-snapshot.js';

const DAY_MS = 86_400_000;

export function tokenizeQuery(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
}

/** Fast substring token hit ratio (avoids per-node NFKC regex/Set allocation in hot loop). */
export function fastTextOverlap(queryTokens: readonly string[], text: string): number {
  const n = queryTokens.length;
  if (n === 0) return 0;
  const lower = text.toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    if (lower.includes(tok)) hits++;
  }
  return hits / n;
}

export function fastEntityOverlap(
  queryTokens: readonly string[],
  entity: EgoSnapshotEntity
): number {
  const n = queryTokens.length;
  if (n === 0) return 0;
  const nameLower = entity.canonicalName.toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    let matched = entity.searchTokens.includes(tok) || nameLower.includes(tok);
    if (!matched) {
      for (const alias of entity.aliases) {
        if (alias.toLowerCase().includes(tok)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) hits++;
  }
  return hits / n;
}

export function isCueTriggerMatched(
  hyp: EgoSnapshotHyperedge,
  queryTokens: readonly string[],
  asOfMs: number
): boolean {
  const cue = hyp.cueTrigger;
  if (!cue || cue.firedAt !== null || cue.cancelledAt !== null) return false;
  if (cue.kind === 'next_call') return true;
  if (cue.kind === 'topic_mentioned') {
    return (
      queryTokens.length === 0 || fastTextOverlap(queryTokens, `${hyp.trigger} ${hyp.summary}`) > 0
    );
  }
  if (cue.fireAt !== null) {
    return Math.abs(Date.parse(cue.fireAt) - asOfMs) <= (cue.leadDays ?? 7) * DAY_MS;
  }
  return false;
}
