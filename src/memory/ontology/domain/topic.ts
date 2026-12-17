/**
 * OntologyTopic domain model (salience/decay, `callerAvoidance`) and strict runtime
 * parser (Section 3.6 of Ferni Dynamic SOTA Ontology specification).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/topic
 */

import {
  ONTOLOGY_SCHEMA_VERSION,
  isIsoTimestamp,
  isOntologyDomain,
  isSensitivityTier,
  normalizeOpenLabel,
  parseTopicId,
  type OntologyDomain,
  type SensitivityTier,
  type TopicId,
} from './primitives.js';

export interface TopicSalience {
  readonly score: number;
  readonly velocity: number;
  readonly halfLifeDays: number;
  readonly callsMentioned10: number;
  readonly lastMentionedAt: string;
}

export interface CallerAvoidance {
  readonly avoided: boolean;
  readonly how: string | null;
  readonly setAt: string | null;
}

export interface OntologyTopic {
  readonly v: typeof ONTOLOGY_SCHEMA_VERSION;
  readonly id: TopicId;
  readonly userId: string;
  readonly slug: string;
  readonly label: string;
  readonly parentTopicId: TopicId | null;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly salience: TopicSalience;
  readonly callerAvoidance: CallerAvoidance;
  readonly forgottenAt: string | null;
}

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (obj: PlainObject, allowed: ReadonlySet<string>): boolean =>
  Object.keys(obj).every((k) => allowed.has(k));
const isBoundedNonEmpty = (v: unknown, maxLen: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= maxLen;
const isFiniteInRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNullableIso = (v: unknown): v is string | null => v === null || isIsoTimestamp(v);

const SALIENCE_KEYS = new Set([
  'score',
  'velocity',
  'halfLifeDays',
  'callsMentioned10',
  'lastMentionedAt',
]);
const AVOIDANCE_KEYS = new Set(['avoided', 'how', 'setAt']);
const TOPIC_DOC_KEYS = new Set(
  'v userId slug label parentTopicId domain sensitivity salience callerAvoidance forgottenAt'.split(
    ' '
  )
);

const MS_PER_DAY = 86_400_000;

/** Normalizes a topic slug to Unicode-safe lowercase kebab-case, or null if empty/invalid. */
export function normalizeTopicSlug(raw: string): string | null {
  return normalizeOpenLabel(raw);
}

export function createDefaultTopicSalience(nowIso: string): TopicSalience {
  return {
    score: 0.5,
    velocity: 0,
    halfLifeDays: 21,
    callsMentioned10: 1,
    lastMentionedAt: nowIso,
  };
}

export function createDefaultCallerAvoidance(): CallerAvoidance {
  return {
    avoided: false,
    how: null,
    setAt: null,
  };
}

/** Computes Ebbinghaus-style exponential attention decay for a topic at `atIso`. */
export function computeDecayedTopicSalience(salience: TopicSalience, atIso: string): number {
  const elapsedMs = Date.parse(atIso) - Date.parse(salience.lastMentionedAt);
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return salience.score;
  const elapsedDays = elapsedMs / MS_PER_DAY;
  const decayed = salience.score * Math.pow(0.5, elapsedDays / salience.halfLifeDays);
  return Math.max(0, Math.min(1, decayed));
}

export function parseTopicSalience(raw: unknown): TopicSalience | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, SALIENCE_KEYS)) return null;
  if (!isFiniteInRange(raw.score, 0, 1) || !isFiniteInRange(raw.velocity, -1, 1)) return null;
  if (
    typeof raw.halfLifeDays !== 'number' ||
    !Number.isFinite(raw.halfLifeDays) ||
    raw.halfLifeDays <= 0
  ) {
    return null;
  }
  if (!isNonNegInt(raw.callsMentioned10) || !isIsoTimestamp(raw.lastMentionedAt)) return null;
  return {
    score: raw.score,
    velocity: raw.velocity,
    halfLifeDays: raw.halfLifeDays,
    callsMentioned10: raw.callsMentioned10,
    lastMentionedAt: raw.lastMentionedAt,
  };
}

export function parseCallerAvoidance(raw: unknown): CallerAvoidance | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, AVOIDANCE_KEYS)) return null;
  if (typeof raw.avoided !== 'boolean') return null;
  if (raw.how !== null && !isBoundedNonEmpty(raw.how, 160)) return null;
  if (!isNullableIso(raw.setAt)) return null;
  if (raw.avoided && raw.setAt === null) return null;
  return {
    avoided: raw.avoided,
    how: raw.how,
    setAt: raw.setAt,
  };
}

/** Strict runtime parser for stored `OntologyTopic` documents. Returns `null` on invalid data. */
export function toOntologyTopic(id: string, data: unknown): OntologyTopic | null {
  const topicId = parseTopicId(id);
  if (!topicId || !isPlainObject(data) || !hasOnlyKeys(data, TOPIC_DOC_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !isBoundedNonEmpty(data.userId, 200)) return null;
  if (typeof data.slug !== 'string') return null;
  const slug = normalizeTopicSlug(data.slug);
  if (!slug || slug !== data.slug) return null;
  if (!isBoundedNonEmpty(data.label, 120)) return null;

  const parentTopicId = data.parentTopicId === null ? null : parseTopicId(data.parentTopicId);
  if (data.parentTopicId !== null && (!parentTopicId || parentTopicId === topicId)) return null;
  if (!isOntologyDomain(data.domain) || !isSensitivityTier(data.sensitivity)) return null;

  const salience = parseTopicSalience(data.salience);
  const callerAvoidance = parseCallerAvoidance(data.callerAvoidance);
  if (!salience || !callerAvoidance || !isNullableIso(data.forgottenAt)) return null;

  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: topicId,
    userId: data.userId,
    slug,
    label: data.label,
    parentTopicId,
    domain: data.domain,
    sensitivity: data.sensitivity,
    salience,
    callerAvoidance,
    forgottenAt: data.forgottenAt,
  };
}
