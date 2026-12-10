/**
 * Shared pure helpers and domain projection types for Wave 2 PR 2.4
 * bidirectional ontology mappers (`src/memory/ontology/mapping/`).
 *
 * Pure domain/use-case boundary: zero Firestore, vendor SDK, or cross-context imports.
 *
 * @module memory/ontology/mapping/shared
 */

import { createHash } from 'node:crypto';
import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  asClaimId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type CalibrationBucket,
  type ClaimId,
  type EntityId,
  type ExternalUriLink,
  type OntologyDomain,
  type OpenLabel,
  type ProvenanceSourceKind,
  type ProvenanceSpan,
  type ProvenanceSpeaker,
  type SensitivityTier,
  type TemporalCertainty,
} from '../domain/primitives.js';
import type { CoreEntityType } from '../domain/entity.js';

const QUOTE_PREVIEW_MAX = 180;
const DISPLAY_TEXT_MAX = 240;

/** True when `ONTOLOGY_MAPPERS=on`. Off by default (zero-read/zero-write no-op). */
export function ontologyMappersEnabled(env: Env = process.env): boolean {
  return flagOn('ONTOLOGY_MAPPERS', env);
}

/** Deterministic opaque hash of a normalized quote (safe in logs & dedupe keys). */
function hashQuote(quote: string): string {
  const norm = quote.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  return `sha256_${createHash('sha256').update(norm).digest('hex').slice(0, 20)}`;
}

/** Deterministic opaque ClaimId derived from an arbitrary source key. */
export function deriveMappedClaimId(prefix: string, seed: string): ClaimId {
  const digest = createHash('sha256').update(`${prefix}|${seed}`).digest('hex').slice(0, 20);
  return asClaimId(`clm_${prefix}_${digest}`);
}

/** Clips verbatim quote text to the schema's 180-char preview budget. */
export function clipQuotePreview(quote: string | undefined | null): string | null {
  if (typeof quote !== 'string') return null;
  const trimmed = quote.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return trimmed.length > 0 ? trimmed.slice(0, QUOTE_PREVIEW_MAX) : null;
}

/** Clips display text cleanly within bounds. */
export function clipText(raw: string, max: number = DISPLAY_TEXT_MAX): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function toIsoOrFallback(
  value: Date | string | undefined | null,
  fallbackIso: string
): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && value.includes('T') && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return fallbackIso;
}

export function toCalendarDayOrNull(value: Date | string | undefined | null): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = Date.parse(`${value}T00:00:00.000Z`);
    if (!Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value) {
      return value;
    }
  }
  return null;
}

export function makeBelief(
  confidence: number,
  observationCount: number,
  calibrationBucket: CalibrationBucket
): BeliefPosterior {
  const mean = Math.max(0, Math.min(1, Number.isFinite(confidence) ? confidence : 0.7));
  const count = Math.max(1, Math.floor(observationCount));
  const baseVariance =
    calibrationBucket === 'contested'
      ? 0.16
      : calibrationBucket === 'direct_confirmed'
        ? 0.02
        : calibrationBucket === 'corroborated_inferred'
          ? 0.05
          : calibrationBucket === 'direct_single'
            ? 0.06
            : 0.1;
  const variance = Math.max(0.005, Math.min(0.25, baseVariance / Math.sqrt(count)));
  return {
    mean: Math.round(mean * 1000) / 1000,
    variance: Math.round(variance * 10000) / 10000,
    observationCount: count,
    calibrationBucket,
  };
}

export function makeTemporalWindow(opts: {
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly eventDate?: string | null;
  readonly recordedAt: string;
  readonly supersededAt?: string | null;
  readonly lastConfirmedAt?: string;
  readonly callerTimeZone?: string | null;
  readonly temporalCertainty?: TemporalCertainty;
}): BiTemporalWindow {
  return {
    validFrom: opts.validFrom,
    validTo: opts.validTo,
    eventDate: opts.eventDate ?? null,
    recordedAt: opts.recordedAt,
    supersededAt: opts.supersededAt ?? null,
    lastConfirmedAt: opts.lastConfirmedAt ?? opts.recordedAt,
    callerTimeZone: opts.callerTimeZone ?? null,
    temporalCertainty: opts.temporalCertainty ?? (opts.eventDate ? 'exact' : 'approximate'),
  };
}

export function makeProvenance(opts: {
  readonly speaker: ProvenanceSpeaker;
  readonly personaId?: string | null;
  readonly sourceKind: ProvenanceSourceKind;
  readonly sessionId?: string | null;
  readonly turnId?: string | null;
  readonly utteredAt: string;
  readonly quote?: string | null;
  readonly externalUri?: string | null;
  readonly kind: 'evidence' | 'claim';
}): ProvenanceSpan {
  const quotePreview = clipQuotePreview(opts.quote);
  const quoteHash = quotePreview ? hashQuote(quotePreview) : null;
  return {
    speaker: opts.speaker,
    personaId: opts.personaId ?? null,
    sourceKind: opts.sourceKind,
    sessionId: opts.sessionId ?? null,
    turnId: opts.turnId ?? null,
    utteredAt: opts.utteredAt,
    charSpan: null,
    quoteHash,
    quotePreview,
    externalUri: opts.externalUri ?? null,
    kind: opts.kind,
  };
}

type MappedEpistemicState =
  | 'asserted'
  | 'corroborated'
  | 'hypothesized'
  | 'contested'
  | 'superseded'
  | 'retracted'
  | 'quarantined';

/** Pure canonical claim projection produced by Wave 2 mappers (compatible with FACT_VERSION=2). */
export interface MappedClaimProjection {
  readonly id: ClaimId;
  readonly userId: string;
  readonly subjectId: EntityId;
  readonly objectEntityId: EntityId | null;
  readonly attribute: string;
  readonly openPredicate: string | null;
  readonly value: string;
  readonly displayText: string;
  readonly scope: readonly string[];
  readonly temporal: BiTemporalWindow;
  readonly epistemicState: MappedEpistemicState;
  readonly belief: BeliefPosterior;
  readonly provenance: ProvenanceSpan;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly retractedByUser: boolean;
  readonly forgottenAt: string | null;
  readonly sourceRefs: readonly string[];
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Pure canonical entity draft produced by Wave 2 mappers. */
export interface MappedEntityDraft {
  readonly id: EntityId;
  readonly type: CoreEntityType;
  readonly canonicalKey: string;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly domains: readonly OntologyDomain[];
  readonly sensitivity: SensitivityTier;
  readonly externalUris: readonly ExternalUriLink[];
  readonly openLabels: readonly OpenLabel[];
  readonly sourceRefs: readonly string[];
}

export type MapperRefusal = 'disabled' | 'invalid' | 'forbidden_raw_transactions';
