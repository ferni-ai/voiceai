/**
 * Pure matching, text-extraction, and ref helpers for the FORGET_DELETES cascade.
 *
 * @module memory/adapters/firestore/forget-cascade-helpers
 */
import { factText } from '../../domain/forgotten.js';

const SOURCE_REF_COLLECTIONS = new Set(['dynamic_facts', 'world_facts', 'extracted_facts']);

export interface CascadeFactRef {
  readonly collection: string;
  readonly id: string;
  readonly data: Record<string, unknown>;
}

export type CascadeHardDeleteFn = (
  userId: string,
  about: (text: string) => boolean,
  deletedRefs: readonly CascadeFactRef[],
  preservedRefs?: readonly CascadeFactRef[]
) => Promise<ForgetCascadeCounts>;

export function deletedCascadeRefs(
  marking: readonly CascadeFactRef[],
  hidden: readonly CascadeFactRef[]
): CascadeFactRef[] {
  const hiddenKeys = new Set(hidden.map((h) => `${h.collection}:${h.id}`));
  return marking.filter((m) => !hiddenKeys.has(`${m.collection}:${m.id}`));
}

export interface ForgetCascadeCounts {
  readonly facts: number;
  readonly sourceRefs: number;
  readonly worldFacts: number;
  readonly summaries: number;
  readonly embeddings: number;
  readonly openLoops: number;
  readonly teammateNotes: number;
  readonly secondaryStores?: number;
}

export const EMPTY_CASCADE_COUNTS: ForgetCascadeCounts = {
  facts: 0,
  sourceRefs: 0,
  worldFacts: 0,
  summaries: 0,
  embeddings: 0,
  openLoops: 0,
  teammateNotes: 0,
  secondaryStores: 0,
};

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 3 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    if (value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'embedding' || k === 'vector' || k === 'userId' || k === 'id') continue;
      collectStrings(v, out, depth + 1);
    }
  }
}

export function docSearchText(data: Record<string, unknown>): string {
  const parts: string[] = [];
  collectStrings(data, parts, 0);
  return parts.join(' ');
}

function claimSearchText(data: Record<string, unknown>): string {
  const span =
    data.provenanceSpan && typeof data.provenanceSpan === 'object'
      ? (data.provenanceSpan as Record<string, unknown>)
      : {};
  const quote = typeof span.quotePreview === 'string' ? span.quotePreview : '';
  return `${factText(data)} ${quote}`.trim();
}

export function extractSourceRefs(
  data: Record<string, unknown>
): Array<{ collection: string; id: string }> {
  if (!Array.isArray(data.sourceRefs)) return [];
  const out: Array<{ collection: string; id: string }> = [];
  for (const raw of data.sourceRefs) {
    if (typeof raw !== 'string') continue;
    const idx = raw.indexOf(':');
    if (idx <= 0) continue;
    const collection = raw.slice(0, idx);
    const id = raw.slice(idx + 1);
    if (SOURCE_REF_COLLECTIONS.has(collection) && id) out.push({ collection, id });
  }
  return out;
}

export function collectMatchedFactIds(
  canonicalDocs: ReadonlyArray<{ readonly id: string; data: () => Record<string, unknown> }>,
  about: (text: string) => boolean,
  alreadyDeletedFactRefs: readonly CascadeFactRef[]
): Set<string> {
  const matched = new Set<string>(
    alreadyDeletedFactRefs.filter((r) => r.collection === 'facts').map((r) => r.id)
  );
  for (const doc of canonicalDocs) {
    if (about(claimSearchText(doc.data()))) matched.add(doc.id);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const doc of canonicalDocs) {
      if (matched.has(doc.id)) continue;
      const deps = doc.data().derivedFromIds;
      if (Array.isArray(deps) && deps.some((id) => typeof id === 'string' && matched.has(id))) {
        matched.add(doc.id);
        grew = true;
      }
    }
  }
  return matched;
}
