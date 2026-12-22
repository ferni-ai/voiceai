/**
 * Cardinality-Aware Bi-Temporal Memory Supersession & Conflict Resolution.
 *
 * Pure L3:memory hexagonal domain module: zero Firestore, I/O, or flag imports.
 * Prevents live memory recall from returning contradictory life-state facts while
 * protecting multi-valued attributes (hobbies, friends, pets, allergies) from accidental
 * collapse and protecting immutable facts (birthday, birthplace) from silent overwrite.
 *
 * @module memory/domain/bi-temporal
 */

type AttributeCardinality = 'immutable' | 'multi_valued' | 'singular_mutable';

interface BiTemporalCandidate {
  readonly id: string;
  readonly factKey?: string;
  readonly value?: string;
  readonly validAt?: string;
  readonly invalidAt?: string;
  readonly validityState?: string;
  readonly updatedAtMs?: number;
  readonly confidence?: number;
}

interface BiTemporalResolutionOptions {
  readonly pastQuery: boolean;
  readonly now: number;
}

const IMMUTABLE_ATTRIBUTES = new Set([
  'birthday',
  'birth_date',
  'birthdate',
  'date_of_birth',
  'birthplace',
  'birth_place',
]);

const MULTI_VALUED_ATTRIBUTES = new Set([
  'hobby',
  'hobbies',
  'interest',
  'interests',
  'friend',
  'friends',
  'pet',
  'pets',
  'skill',
  'skills',
  'allergy',
  'allergies',
  'book',
  'books',
  'goal',
  'goals',
  'sibling',
  'siblings',
  'child',
  'children',
  'medication',
  'medications',
  'preference',
  'preferences',
  'project',
  'projects',
  'language',
  'languages',
  'memory',
  'note',
]);

function extractAttributeName(factKey: string): string {
  const sep = Math.max(factKey.lastIndexOf(':'), factKey.lastIndexOf('|'));
  const raw = sep >= 0 ? factKey.slice(sep + 1) : factKey;
  return raw.trim().toLowerCase().replace(/\s+/g, '_');
}

function classifyAttributeCardinality(factKey: string): AttributeCardinality {
  const attr = extractAttributeName(factKey);
  if (IMMUTABLE_ATTRIBUTES.has(attr)) return 'immutable';
  if (MULTI_VALUED_ATTRIBUTES.has(attr)) return 'multi_valued';
  return 'singular_mutable';
}

function effectiveTimestampMs(item: BiTemporalCandidate): number {
  if (typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)) {
    return item.updatedAtMs;
  }
  const parsed = item.validAt ? Date.parse(item.validAt) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function isBiTemporallyClosed(item: BiTemporalCandidate, now: number): boolean {
  if (item.validityState === 'past') return true;
  const end = item.invalidAt ? Date.parse(item.invalidAt) : NaN;
  return Number.isFinite(end) && end <= now;
}

function normalizedValueOf(item: BiTemporalCandidate): string {
  return (item.value ?? item.id).trim().toLowerCase();
}

function isPreferable<T extends BiTemporalCandidate>(candidate: T, current: T): boolean {
  const candTs = effectiveTimestampMs(candidate);
  const currTs = effectiveTimestampMs(current);
  if (candTs !== currTs) return candTs > currTs;
  return (candidate.confidence ?? 0) >= (current.confidence ?? 0);
}

/**
 * Resolve a recall candidate set using cardinality-aware bi-temporal rules:
 * - Closed facts (`invalidAt <= now` or `validityState === 'past'`) are excluded unless `pastQuery`.
 * - Multi-valued attributes (`hobby`, `friend`, `pet`, `allergy`, ...) preserve all distinct values
 *   and dedupe only identical values (keeping the freshest).
 * - Immutable attributes (`birthday`, `birthplace`) preserve conflicting values rather than
 *   silently dropping an earlier record, deduping only identical values.
 * - Singular mutable life-state attributes (`employer`, `city`, `partner`, `role`, ...) collapse
 *   to the freshest active record on present-tense queries, while preserving historical versions
 *   when `pastQuery` is true.
 */
export function resolveBiTemporalRecalls<T extends BiTemporalCandidate>(
  items: readonly T[],
  options: BiTemporalResolutionOptions
): T[] {
  const { pastQuery, now } = options;
  const unkeyed: T[] = [];
  const grouped = new Map<string, T[]>();

  for (const item of items) {
    if (!pastQuery && isBiTemporallyClosed(item, now)) continue;
    if (!item.factKey) {
      unkeyed.push(item);
      continue;
    }
    const key = item.factKey.trim().toLowerCase();
    const bucket = grouped.get(key);
    if (bucket) bucket.push(item);
    else grouped.set(key, [item]);
  }

  const resolved: T[] = [...unkeyed];

  for (const [key, bucket] of grouped) {
    const cardinality = classifyAttributeCardinality(key);

    if (cardinality === 'multi_valued' || cardinality === 'immutable' || pastQuery) {
      // Deduplicate only identical values; preserve distinct multi-valued items,
      // contested immutable records, or historical states for past-tense questions.
      const byValue = new Map<string, T>();
      for (const item of bucket) {
        const valKey = normalizedValueOf(item);
        const existing = byValue.get(valKey);
        if (!existing || isPreferable(item, existing)) {
          byValue.set(valKey, item);
        }
      }
      resolved.push(...byValue.values());
      continue;
    }

    // Singular mutable attribute on a present-tense query: keep the single freshest record.
    let winner = bucket[0];
    for (let i = 1; i < bucket.length; i += 1) {
      if (isPreferable(bucket[i], winner)) {
        winner = bucket[i];
      }
    }
    resolved.push(winner);
  }

  return resolved;
}
