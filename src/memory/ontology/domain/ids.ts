/**
 * Branded ontology identifiers, schema version, canonical enums, and strict
 * timestamp/calendar-day guards shared across PR 2.1, PR 2.2, and PR 2.3.
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/ids
 */

export const ONTOLOGY_SCHEMA_VERSION = 2 as const;

declare const ONTOLOGY_ID_BRAND: unique symbol;

/** Opaque branded ID — safe in Firestore paths and logs (never carries raw PII). */
export type BrandedOntologyId<Kind extends string> = string & {
  readonly [ONTOLOGY_ID_BRAND]: Kind;
};

export type EntityId = BrandedOntologyId<'EntityId'>;
export type ClaimId = BrandedOntologyId<'ClaimId'>;
export type EdgeId = BrandedOntologyId<'EdgeId'>;
export type HyperedgeId = BrandedOntologyId<'HyperedgeId'>;
export type ConceptId = BrandedOntologyId<'ConceptId'>;
export type TopicId = BrandedOntologyId<'TopicId'>;
export type PredictionId = BrandedOntologyId<'PredictionId'>;

const ONTOLOGY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,199}$/;

/** Safe opaque ontology identifier: no slashes, no path traversal, no whitespace. */
export function isValidOntologyId(value: unknown): value is string {
  return typeof value === 'string' && ONTOLOGY_ID_RE.test(value) && !value.includes('..');
}

const makeIdParser =
  <Kind extends string>() =>
  (value: unknown): BrandedOntologyId<Kind> | null =>
    isValidOntologyId(value) ? (value as BrandedOntologyId<Kind>) : null;

const makeIdConstructor =
  <Kind extends string>(label: Kind) =>
  (value: string): BrandedOntologyId<Kind> => {
    if (!isValidOntologyId(value)) {
      throw new Error(`Invalid ${label}: must match opaque ontology ID format`);
    }
    return value as BrandedOntologyId<Kind>;
  };

export const parseEntityId = makeIdParser<'EntityId'>();
export const asEntityId = makeIdConstructor<'EntityId'>('EntityId');
export const parseClaimId = makeIdParser<'ClaimId'>();
export const asClaimId = makeIdConstructor<'ClaimId'>('ClaimId');
export const parseEdgeId = makeIdParser<'EdgeId'>();
export const asEdgeId = makeIdConstructor<'EdgeId'>('EdgeId');
export const parseHyperedgeId = makeIdParser<'HyperedgeId'>();
export const asHyperedgeId = makeIdConstructor<'HyperedgeId'>('HyperedgeId');
export const parseConceptId = makeIdParser<'ConceptId'>();
export const asConceptId = makeIdConstructor<'ConceptId'>('ConceptId');
export const parseTopicId = makeIdParser<'TopicId'>();
export const asTopicId = makeIdConstructor<'TopicId'>('TopicId');
export const parsePredictionId = makeIdParser<'PredictionId'>();
export const asPredictionId = makeIdConstructor<'PredictionId'>('PredictionId');

/** 7 canonical persona visibility domains (W1). */
export const ONTOLOGY_DOMAINS = [
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
] as const;
export type OntologyDomain = (typeof ONTOLOGY_DOMAINS)[number];
const DOMAIN_SET: ReadonlySet<string> = new Set(ONTOLOGY_DOMAINS);
export const isOntologyDomain = (value: unknown): value is OntologyDomain =>
  typeof value === 'string' && DOMAIN_SET.has(value);

export const SENSITIVITY_TIERS = [
  'ordinary',
  'let_them_lead',
  'private_sensitive',
  'crisis_locked',
  'minor_held',
] as const;
export type SensitivityTier = (typeof SENSITIVITY_TIERS)[number];
const SENSITIVITY_SET: ReadonlySet<string> = new Set(SENSITIVITY_TIERS);
export const isSensitivityTier = (value: unknown): value is SensitivityTier =>
  typeof value === 'string' && SENSITIVITY_SET.has(value);

export const TEMPORAL_CERTAINTIES = ['exact', 'approximate', 'inferred', 'unbounded'] as const;
export type TemporalCertainty = (typeof TEMPORAL_CERTAINTIES)[number];

export const PROVENANCE_SPEAKERS = [
  'caller',
  'persona',
  'callee',
  'external_source',
  'system_inference',
] as const;
export type ProvenanceSpeaker = (typeof PROVENANCE_SPEAKERS)[number];

export const PROVENANCE_SOURCE_KINDS = [
  'voice_turn',
  'text_turn',
  'app_correction',
  'after_call_summary',
  'live_tool',
  'onboarding',
  'external_port',
  'consolidation',
  'backfill',
] as const;
export type ProvenanceSourceKind = (typeof PROVENANCE_SOURCE_KINDS)[number];

export const CALIBRATION_BUCKETS = [
  'direct_confirmed',
  'direct_single',
  'corroborated_inferred',
  'single_inferred',
  'contested',
] as const;
export type CalibrationBucket = (typeof CALIBRATION_BUCKETS)[number];

export const EXTERNAL_URI_PROVIDERS = [
  'google_calendar',
  'eventkit',
  'contacts',
  'apple_health',
  'whoop',
  'plaid',
  'spotify',
  'gmail',
  'voiceai_legacy',
] as const;
export type ExternalUriProvider = (typeof EXTERNAL_URI_PROVIDERS)[number];

/** Strict ISO-8601 UTC/offset timestamp check. */
export function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.includes('T') && !Number.isNaN(Date.parse(value));
}

const CALENDAR_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strict YYYY-MM-DD calendar day check (rejects invalid dates like 2026-02-30). */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !CALENDAR_DAY_RE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

/** 3-date temporal anchor (Mastra OM + Graphiti bi-temporal model). */
export interface BiTemporalWindow {
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly eventDate: string | null;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly lastConfirmedAt: string;
  readonly callerTimeZone: string | null;
  readonly temporalCertainty: TemporalCertainty;
}

/** Exact turn-span provenance (#1442 / R1 / DoubtMem). */
export interface ProvenanceSpan {
  readonly speaker: ProvenanceSpeaker;
  readonly personaId: string | null;
  readonly sourceKind: ProvenanceSourceKind;
  readonly sessionId: string | null;
  readonly turnId: string | null;
  readonly utteredAt: string;
  readonly charSpan: readonly [number, number] | null;
  readonly quoteHash: string | null;
  readonly quotePreview: string | null;
  readonly externalUri: string | null;
  readonly kind: 'evidence' | 'claim';
}

/** Bayesian belief posterior for uncertainty calibration & active curiosity. */
export interface BeliefPosterior {
  readonly mean: number;
  readonly variance: number;
  readonly observationCount: number;
  readonly calibrationBucket: CalibrationBucket;
}

/** Open, evidence-linked label attached to any entity, claim, or concept (#3682 Step 5). */
export interface OpenLabel {
  readonly label: string;
  readonly conceptId: ConceptId | null;
  readonly confidence: number;
  readonly evidenceClaimIds: readonly ClaimId[];
  readonly addedAt: string;
}

export interface ExternalUriLink {
  readonly uri: string;
  readonly provider: ExternalUriProvider;
  readonly linkedAt: string;
  readonly confidence: number;
}

export interface SalienceState {
  readonly baseImportance: number;
  readonly emotionalWeight: number;
  readonly stabilityDays: number;
  readonly lastActivatedAt: string;
  readonly mentionCount: number;
  readonly recallCount: number;
}
