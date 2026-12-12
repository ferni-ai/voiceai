/**
 * Shared ontology value objects and strict runtime parsers: bi-temporal bounds,
 * provenance spans, Bayesian belief posteriors, salience states, open labels,
 * and external URI links (Section 3.1–3.2 of Ferni Dynamic SOTA Ontology spec).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 * Re-exports all branded IDs and domain enums from `./ids.js`.
 *
 * @module memory/ontology/domain/primitives
 */

import {
  CALIBRATION_BUCKETS,
  EXTERNAL_URI_PROVIDERS,
  PROVENANCE_SOURCE_KINDS,
  PROVENANCE_SPEAKERS,
  TEMPORAL_CERTAINTIES,
  isCalendarDay,
  isIsoTimestamp,
  parseClaimId,
  parseConceptId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type CalibrationBucket,
  type ClaimId,
  type ExternalUriLink,
  type ExternalUriProvider,
  type OpenLabel,
  type ProvenanceSourceKind,
  type ProvenanceSpan,
  type ProvenanceSpeaker,
  type SalienceState,
  type TemporalCertainty,
} from './ids.js';

export * from './ids.js';

type PlainObject = Record<string, unknown>;
const isPlainObject = (v: unknown): v is PlainObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (obj: PlainObject, allowed: ReadonlySet<string>): boolean =>
  Object.keys(obj).every((k) => allowed.has(k));
const isFiniteInRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNullableIso = (v: unknown): v is string | null => v === null || isIsoTimestamp(v);
const isNullableNonEmptyString = (v: unknown): v is string | null =>
  v === null || (typeof v === 'string' && v.trim().length > 0);
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string';

const TEMPORAL_CERTAINTY_SET: ReadonlySet<string> = new Set(TEMPORAL_CERTAINTIES);
const BI_TEMPORAL_KEYS = new Set(
  'validFrom validTo eventDate recordedAt supersededAt lastConfirmedAt callerTimeZone temporalCertainty'.split(
    ' '
  )
);

function parseBiTemporalFields(raw: PlainObject): {
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly eventDate: string | null;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly lastConfirmedAt: string;
} | null {
  const { validFrom, validTo, eventDate, recordedAt, supersededAt, lastConfirmedAt } = raw;
  if (!isNullableIso(validFrom) || !isNullableIso(validTo) || !isNullableIso(supersededAt)) {
    return null;
  }
  if (validFrom !== null && validTo !== null && Date.parse(validTo) < Date.parse(validFrom)) {
    return null;
  }
  if (eventDate !== null && !isCalendarDay(eventDate)) return null;
  if (!isIsoTimestamp(recordedAt) || !isIsoTimestamp(lastConfirmedAt)) return null;
  return { validFrom, validTo, eventDate, recordedAt, supersededAt, lastConfirmedAt };
}

export function parseBiTemporalWindow(raw: unknown): BiTemporalWindow | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, BI_TEMPORAL_KEYS)) return null;
  const times = parseBiTemporalFields(raw);
  if (!times) return null;
  const { callerTimeZone, temporalCertainty } = raw;
  if (!isNullableNonEmptyString(callerTimeZone)) return null;
  if (typeof temporalCertainty !== 'string' || !TEMPORAL_CERTAINTY_SET.has(temporalCertainty)) {
    return null;
  }
  return { ...times, callerTimeZone, temporalCertainty: temporalCertainty as TemporalCertainty };
}

const SPEAKER_SET: ReadonlySet<string> = new Set(PROVENANCE_SPEAKERS);
const SOURCE_KIND_SET: ReadonlySet<string> = new Set(PROVENANCE_SOURCE_KINDS);
const PROVENANCE_KEYS = new Set(
  'speaker personaId sourceKind sessionId turnId utteredAt charSpan quoteHash quotePreview externalUri kind'.split(
    ' '
  )
);

function parseCharSpan(raw: unknown): readonly [number, number] | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length !== 2) return undefined;
  const [start, end] = raw as readonly unknown[];
  return isNonNegInt(start) && isNonNegInt(end) && end >= start ? [start, end] : undefined;
}

function parseProvenanceMeta(raw: PlainObject): {
  readonly speaker: ProvenanceSpeaker;
  readonly personaId: string | null;
  readonly sourceKind: ProvenanceSourceKind;
  readonly sessionId: string | null;
  readonly turnId: string | null;
  readonly utteredAt: string;
  readonly kind: 'evidence' | 'claim';
} | null {
  const { speaker, personaId, sourceKind, sessionId, turnId, utteredAt, kind } = raw;
  if (typeof speaker !== 'string' || !SPEAKER_SET.has(speaker)) return null;
  if (typeof sourceKind !== 'string' || !SOURCE_KIND_SET.has(sourceKind)) return null;
  if (!isNullableString(personaId) || !isNullableString(sessionId) || !isNullableString(turnId)) {
    return null;
  }
  if (!isIsoTimestamp(utteredAt) || (kind !== 'evidence' && kind !== 'claim')) return null;
  return {
    speaker: speaker as ProvenanceSpeaker,
    personaId,
    sourceKind: sourceKind as ProvenanceSourceKind,
    sessionId,
    turnId,
    utteredAt,
    kind,
  };
}

export function parseProvenanceSpan(raw: unknown): ProvenanceSpan | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, PROVENANCE_KEYS)) return null;
  const meta = parseProvenanceMeta(raw);
  const charSpan = parseCharSpan(raw.charSpan);
  if (!meta || charSpan === undefined) return null;
  const { quoteHash, quotePreview, externalUri } = raw;
  if (!isNullableNonEmptyString(quoteHash) || !isNullableNonEmptyString(externalUri)) return null;
  if (!isNullableString(quotePreview) || (quotePreview !== null && quotePreview.length > 180)) {
    return null;
  }
  return { ...meta, charSpan, quoteHash, quotePreview, externalUri };
}

const CALIBRATION_SET: ReadonlySet<string> = new Set(CALIBRATION_BUCKETS);
const BELIEF_KEYS = new Set(['mean', 'variance', 'observationCount', 'calibrationBucket']);

export function parseBeliefPosterior(raw: unknown): BeliefPosterior | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, BELIEF_KEYS)) return null;
  if (!isFiniteInRange(raw.mean, 0, 1) || !isFiniteInRange(raw.variance, 0, 0.25)) return null;
  if (!isNonNegInt(raw.observationCount)) return null;
  if (typeof raw.calibrationBucket !== 'string' || !CALIBRATION_SET.has(raw.calibrationBucket)) {
    return null;
  }
  return {
    mean: raw.mean,
    variance: raw.variance,
    observationCount: raw.observationCount,
    calibrationBucket: raw.calibrationBucket as CalibrationBucket,
  };
}

const OPEN_LABEL_RE = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,78}[\p{L}\p{N}])?$/u;
const OPEN_LABEL_KEYS = new Set([
  'label',
  'conceptId',
  'confidence',
  'evidenceClaimIds',
  'addedAt',
]);

/** Normalizes an open label to Unicode-safe lowercase kebab-case, or null if empty/invalid. */
export function normalizeOpenLabel(raw: string): string | null {
  const folded = raw
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return folded && folded.length <= 80 && OPEN_LABEL_RE.test(folded) ? folded : null;
}

export function parseOpenLabel(raw: unknown): OpenLabel | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, OPEN_LABEL_KEYS)) return null;
  if (typeof raw.label !== 'string') return null;
  const normalized = normalizeOpenLabel(raw.label);
  if (!normalized || normalized !== raw.label) return null;
  const conceptId = raw.conceptId === null ? null : parseConceptId(raw.conceptId);
  if (raw.conceptId !== null && !conceptId) return null;
  if (!isFiniteInRange(raw.confidence, 0, 1) || !Array.isArray(raw.evidenceClaimIds)) return null;
  const evidenceClaimIds: ClaimId[] = [];
  for (const item of raw.evidenceClaimIds) {
    const id = parseClaimId(item);
    if (!id) return null;
    evidenceClaimIds.push(id);
  }
  if (!isIsoTimestamp(raw.addedAt)) return null;
  return {
    label: normalized,
    conceptId,
    confidence: raw.confidence,
    evidenceClaimIds,
    addedAt: raw.addedAt,
  };
}

const PROVIDER_SET: ReadonlySet<string> = new Set(EXTERNAL_URI_PROVIDERS);
const EXTERNAL_URI_KEYS = new Set(['uri', 'provider', 'linkedAt', 'confidence']);

export function parseExternalUriLink(raw: unknown): ExternalUriLink | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, EXTERNAL_URI_KEYS)) return null;
  if (typeof raw.uri !== 'string' || !raw.uri.trim() || raw.uri.length > 300) return null;
  if (typeof raw.provider !== 'string' || !PROVIDER_SET.has(raw.provider)) return null;
  if (!isIsoTimestamp(raw.linkedAt) || !isFiniteInRange(raw.confidence, 0, 1)) return null;
  return {
    uri: raw.uri,
    provider: raw.provider as ExternalUriProvider,
    linkedAt: raw.linkedAt,
    confidence: raw.confidence,
  };
}

const SALIENCE_KEYS = new Set(
  'baseImportance emotionalWeight stabilityDays lastActivatedAt mentionCount recallCount'.split(' ')
);

export function createDefaultSalienceState(nowIso: string): SalienceState {
  return {
    baseImportance: 0.5,
    emotionalWeight: 0,
    stabilityDays: 14,
    lastActivatedAt: nowIso,
    mentionCount: 1,
    recallCount: 0,
  };
}

export function parseSalienceState(raw: unknown): SalienceState | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, SALIENCE_KEYS)) return null;
  if (!isFiniteInRange(raw.baseImportance, 0, 1) || !isFiniteInRange(raw.emotionalWeight, 0, 1)) {
    return null;
  }
  if (
    typeof raw.stabilityDays !== 'number' ||
    !Number.isFinite(raw.stabilityDays) ||
    raw.stabilityDays <= 0
  ) {
    return null;
  }
  if (!isIsoTimestamp(raw.lastActivatedAt)) return null;
  if (!isNonNegInt(raw.mentionCount) || !isNonNegInt(raw.recallCount)) return null;
  return {
    baseImportance: raw.baseImportance,
    emotionalWeight: raw.emotionalWeight,
    stabilityDays: raw.stabilityDays,
    lastActivatedAt: raw.lastActivatedAt,
    mentionCount: raw.mentionCount,
    recallCount: raw.recallCount,
  };
}
