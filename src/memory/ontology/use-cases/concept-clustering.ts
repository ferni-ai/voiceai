/**
 * Pure clustering, cosine similarity, PII scrubbing/rejection, and slot-overlap
 * helpers for weekly offline Concept Lattice evolution.
 *
 * Pure module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/use-cases/concept-clustering
 */

import type { ConceptEntityTarget, SlotSchema } from '../domain/concept.js';
import { normalizeOpenLabel, type ConceptId, type OntologyDomain } from '../domain/primitives.js';

export const MIN_GLOBAL_DISTINCT_CALLERS = 10;
export const DEFAULT_CLUSTER_COSINE_THRESHOLD = 0.82;
export const DEFAULT_GLOBAL_COHERENCE_THRESHOLD = 0.82;
export const DEFAULT_USER_COHERENCE_THRESHOLD = 0.78;
export const DEFAULT_MERGE_COSINE_THRESHOLD = 0.9;
export const DEFAULT_MERGE_SLOT_OVERLAP = 0.75;
export const MIN_USER_INSTANCES = 3;
export const MIN_USER_SESSIONS = 2;

export interface ConceptObservation {
  readonly label: string;
  /** Opaque caller hash/ID used only for k-anonymity distinct counting (never persisted globally). */
  readonly callerHash: string;
  readonly sessionId: string;
  readonly domain: OntologyDomain;
  readonly coreEntityType: ConceptEntityTarget;
  readonly embedding: readonly number[];
  readonly observedAt: string;
  readonly parentConceptIds?: readonly ConceptId[];
}

export interface ObservationCluster {
  readonly canonicalLabel: string;
  readonly rawCanonicalLabel: string;
  readonly domain: OntologyDomain;
  readonly coreEntityType: ConceptEntityTarget;
  readonly centroid: readonly number[];
  readonly instanceCount: number;
  readonly distinctCallers: number;
  readonly distinctSessions: number;
  readonly semanticCoherence: number;
  readonly lastObservedAt: string;
  readonly parentConceptIds: readonly ConceptId[];
  readonly memberLabels: readonly string[];
  readonly rawMemberLabels: readonly string[];
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const DOMAIN_RE = /\b[a-z0-9-]+\.(?:com|org|net|io|gov|edu)\b/i;
const PHONE_RE = /(?:\+?\d[\d\s().-]{6,}\d|\b555[-.\s]?01\d{2}\b|\b\d{3}[-.\s]\d{4}\b)/;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const LONG_DIGITS_RE = /\d{4,}/;
const QUOTE_CHAR_RE = /["'“”‘’]/;
const PERSONAL_POSSESSIVE_RE =
  /\b(?:my|our|his|her)[\s-]+(?:sister|brother|mom|mother|dad|father|wife|husband|partner|son|daughter|dog|cat|pet|boss|therapist|doctor|friend)\b/i;
const POSSESSIVE_SLUG_RE =
  /^(?:my|our)-(?:sister|brother|mom|mother|dad|father|wife|husband|partner|son|daughter|dog|cat|pet|boss|friend)(?:-|$)/;
const FIRST_PERSON_UTTERANCE_RE =
  /\b(?:i|we)\s+(?:told|said|hate|love|feel|called|texted|met|went|have|am|was)\b/i;
const CALLER_ID_RE = /\b(?:u-[a-z0-9_-]{3,}|uid:[a-z0-9_-]+|user:[a-z0-9_-]+)\b/i;

/** Computes cosine similarity in [-1, 1] for two equal-length finite vectors; returns 0 otherwise. */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Returns true if `text` contains caller PII, quotes, phone numbers, emails,
 * personal-possessive references, caller IDs, or any explicit blocked term.
 */
export function containsCallerPii(
  text: string,
  extraBlockedTerms: readonly string[] = []
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (
    EMAIL_RE.test(trimmed) ||
    DOMAIN_RE.test(trimmed) ||
    PHONE_RE.test(trimmed) ||
    SSN_RE.test(trimmed) ||
    LONG_DIGITS_RE.test(trimmed) ||
    QUOTE_CHAR_RE.test(trimmed) ||
    PERSONAL_POSSESSIVE_RE.test(trimmed) ||
    FIRST_PERSON_UTTERANCE_RE.test(trimmed) ||
    CALLER_ID_RE.test(trimmed)
  ) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  for (const term of extraBlockedTerms) {
    const clean = term.trim().toLowerCase();
    if (clean.length < 2) continue;
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp(clean)}(?:$|[^\\p{L}\\p{N}])`, 'u');
    if (re.test(lower)) return true;
  }
  return false;
}

/**
 * Validates and normalizes a candidate global MKB concept slug.
 * Returns `null` if the label contains PII, quotes, personal possessives, or exceeds generic bounds.
 */
export function sanitizeGlobalConceptLabel(
  rawLabel: string,
  extraBlockedTerms: readonly string[] = []
): string | null {
  if (containsCallerPii(rawLabel, extraBlockedTerms)) return null;
  const normalized = normalizeOpenLabel(rawLabel);
  if (!normalized || normalized.length > 60) return null;
  if (POSSESSIVE_SLUG_RE.test(normalized)) return null;
  if (normalized.split('-').length > 5) return null;
  return normalized;
}

/** Derives a safe generic display name from a validated kebab-case concept slug. */
export function displayNameFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function lexicalOverlap(a: string, b: string): number {
  const tokensA = new Set(a.split('-').filter(Boolean));
  const tokensB = new Set(b.split('-').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  for (const token of tokensA) if (tokensB.has(token)) shared += 1;
  return shared / Math.max(tokensA.size, tokensB.size);
}

function computeCentroid(vectors: ReadonlyArray<readonly number[]>): number[] {
  const dim = vectors[0]?.length ?? 0;
  if (dim === 0) return [];
  const sums = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dim; i++) {
      sums[i] = (sums[i] ?? 0) + (vec[i] ?? 0);
    }
  }
  const count = vectors.length;
  return sums.map((v) => v / count);
}

function pickMostFrequentLabel(labels: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  let best = labels[0] ?? 'concept';
  let bestCount = -1;
  for (const [label, count] of counts) {
    if (count > bestCount || (count === bestCount && label < best)) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Groups `ConceptObservation` records into semantic clusters using cosine similarity
 * (`>= cosineThreshold`, default 0.82) plus lexical reinforcement within matching
 * `(domain, coreEntityType)`.
 */
export function clusterObservations(
  observations: readonly ConceptObservation[],
  cosineThreshold = DEFAULT_CLUSTER_COSINE_THRESHOLD
): ObservationCluster[] {
  interface MutableCluster {
    domain: OntologyDomain;
    coreEntityType: ConceptEntityTarget;
    items: ConceptObservation[];
    labels: string[];
    centroid: number[];
  }

  const buckets: MutableCluster[] = [];

  for (const obs of observations) {
    const normalized = normalizeOpenLabel(obs.label);
    if (!normalized || obs.embedding.length === 0) continue;

    let bestCluster: MutableCluster | null = null;
    let bestScore = -1;

    for (const cluster of buckets) {
      if (cluster.domain !== obs.domain || cluster.coreEntityType !== obs.coreEntityType) continue;
      if (cluster.centroid.length !== obs.embedding.length) continue;
      const cos = cosineSimilarity(obs.embedding, cluster.centroid);
      const lex = lexicalOverlap(normalized, cluster.labels[0] ?? '');
      const combined = cos + (lex >= 0.5 ? 0.03 : 0);
      if (cos >= cosineThreshold && combined > bestScore) {
        bestScore = combined;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      bestCluster.items.push(obs);
      bestCluster.labels.push(normalized);
      bestCluster.centroid = computeCentroid(bestCluster.items.map((item) => item.embedding));
    } else {
      buckets.push({
        domain: obs.domain,
        coreEntityType: obs.coreEntityType,
        items: [obs],
        labels: [normalized],
        centroid: [...obs.embedding],
      });
    }
  }

  return buckets.map((cluster) => {
    const callers = new Set(cluster.items.map((item) => item.callerHash));
    const sessions = new Set(cluster.items.map((item) => item.sessionId));
    const coherence =
      cluster.items.reduce(
        (sum, item) => sum + Math.max(0, cosineSimilarity(item.embedding, cluster.centroid)),
        0
      ) / cluster.items.length;
    const latest = cluster.items.reduce(
      (max, item) => (item.observedAt > max ? item.observedAt : max),
      cluster.items[0]?.observedAt ?? new Date(0).toISOString()
    );
    const parentSet = new Set<ConceptId>();
    for (const item of cluster.items) {
      for (const parentId of item.parentConceptIds ?? []) parentSet.add(parentId);
    }

    const rawLabels = cluster.items.map((item) => item.label.trim()).filter((l) => l.length > 0);
    return {
      canonicalLabel: pickMostFrequentLabel(cluster.labels),
      rawCanonicalLabel: pickMostFrequentLabel(rawLabels),
      domain: cluster.domain,
      coreEntityType: cluster.coreEntityType,
      centroid: cluster.centroid,
      instanceCount: cluster.items.length,
      distinctCallers: callers.size,
      distinctSessions: sessions.size,
      semanticCoherence: Number(coherence.toFixed(4)),
      lastObservedAt: latest,
      parentConceptIds: [...parentSet],
      memberLabels: [...new Set(cluster.labels)],
      rawMemberLabels: [...new Set(rawLabels)],
    };
  });
}

/** Computes Jaccard overlap ratio in [0, 1] over slot names between two concepts. */
export function computeSlotOverlap(
  slotsA: readonly SlotSchema[],
  slotsB: readonly SlotSchema[]
): number {
  if (slotsA.length === 0 && slotsB.length === 0) return 1;
  const setA = new Set(slotsA.map((s) => s.name));
  const setB = new Set(slotsB.map((s) => s.name));
  let intersection = 0;
  for (const name of setA) if (setB.has(name)) intersection += 1;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}
