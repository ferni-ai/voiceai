/**
 * Live bridge from deep extraction into Ferni's SOTA bi-temporal ontology
 * (`OntologyEntity`, `OntologyEdge`, `OntologyTopic`).
 *
 * Pure use-case module: zero Firestore imports (depends only on domain & ports).
 * Strictly gated by `ONTOLOGY_CORE` (zero reads/writes when off).
 *
 * @module memory/ontology/use-cases/ontology-ingest-bridge
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  normalizeToCanonicalDomain,
  toOntologyDomain,
  type CanonicalLifeDomain,
} from '../domain/canonical-domains.js';
import { isCoreEntityType, type CoreEntityType } from '../domain/entity.js';
import {
  asEntityId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type EntityId,
  type OntologyDomain,
  type ProvenanceSpan,
} from '../domain/primitives.js';
import { isBinaryPredicate, type BinaryPredicate } from '../domain/relationship.js';
import {
  computeDecayedTopicSalience,
  parseCallerAvoidance,
  parseTopicSalience,
} from '../domain/topic.js';
import type { OntologyGraphStore } from '../ports/graph-store.js';
import type { OntologyEntityStore } from '../ports/ontology-store.js';
import { ontologyCoreEnabled } from './entity-redirect.js';
import { upsertEntity } from './entity-writer.js';
import { upsertEdge, upsertTopic } from './graph-writer.js';

const log = createLogger({ module: 'ontology-ingest-bridge' });
const SELF_NAMES = new Set(['user', 'self', 'me', 'caller', 'i']);
const MAX_ITEMS = 25;

export interface ExtractionOntologyPayload {
  readonly sessionId: string;
  readonly entities: ReadonlyArray<{
    readonly name: string;
    readonly type: string;
    readonly confidence?: number;
  }>;
  readonly relationships: ReadonlyArray<{
    readonly source: string;
    readonly target: string;
    readonly type: string;
    readonly strength?: number;
  }>;
  readonly categories?: readonly string[];
  readonly timestamp?: Date;
}

export interface OntologyIngestCounts {
  readonly entitiesUpserted: number;
  readonly edgesUpserted: number;
  readonly topicsUpserted: number;
}

const ENTITY_TYPE_ALIAS: Readonly<Record<string, CoreEntityType>> = {
  people: 'person',
  contact: 'person',
  company: 'organization',
  org: 'organization',
  location: 'place',
  city: 'place',
  meeting: 'event',
  appointment: 'event',
  dream: 'goal',
  aspiration: 'goal',
  promise: 'commitment',
  task: 'commitment',
  reminder: 'commitment',
  habit: 'habit_pattern',
  routine: 'habit_pattern',
  pattern: 'habit_pattern',
  document: 'artifact',
  concept: 'artifact',
  thing: 'artifact',
  stressor: 'stressor_trigger',
  trigger: 'stressor_trigger',
  health: 'health_metric',
  medication: 'health_metric',
  bill: 'financial_account',
  subscription: 'financial_account',
  boundary: 'belief_boundary',
  belief: 'belief_boundary',
  animal: 'pet',
};

const PREDICATE_ALIAS: Readonly<Record<string, BinaryPredicate>> = {
  family: 'family_of',
  social: 'friend_of',
  friend: 'friend_of',
  professional: 'colleague_of',
  colleague: 'colleague_of',
  works_with: 'colleague_of',
  romantic: 'partner_of',
  romantic_partner: 'partner_of',
  romantic_with: 'partner_of',
  partner: 'partner_of',
  lives_at: 'lives_in',
  committed_to: 'commits_to',
  requires: 'depends_on',
  supports: 'advances',
  helps: 'enables',
  other: 'knows',
};

function mapRawEntityType(raw: string): CoreEntityType {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return isCoreEntityType(norm) ? norm : (ENTITY_TYPE_ALIAS[norm] ?? 'artifact');
}

function mapRawPredicate(raw: string): BinaryPredicate {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return isBinaryPredicate(norm) ? norm : (PREDICATE_ALIAS[norm] ?? 'knows');
}

function defaultBelief(confidence: number): BeliefPosterior {
  const mean = Math.max(0.05, Math.min(0.99, Number.isFinite(confidence) ? confidence : 0.7));
  return { mean, variance: 0.12, observationCount: 1, calibrationBucket: 'single_inferred' };
}

function buildTemporal(nowIso: string): BiTemporalWindow {
  return {
    validFrom: null,
    validTo: null,
    eventDate: null,
    recordedAt: nowIso,
    supersededAt: null,
    lastConfirmedAt: nowIso,
    callerTimeZone: null,
    temporalCertainty: 'approximate',
  };
}

function buildProvenance(nowIso: string, sessionId: string): ProvenanceSpan {
  return {
    speaker: 'system_inference',
    personaId: 'ferni',
    sourceKind: 'after_call_summary',
    sessionId,
    turnId: null,
    utteredAt: nowIso,
    charSpan: null,
    quoteHash: null,
    quotePreview: null,
    externalUri: null,
    kind: 'claim',
  };
}

/**
 * Ingest deep-extraction entities, relationships, and topic hints into the
 * canonical bi-temporal ontology stores. Strictly gated by `ONTOLOGY_CORE`.
 */
export async function ingestExtractionToOntology(
  entityStore: OntologyEntityStore,
  graphStore: OntologyGraphStore,
  userId: string,
  payload: ExtractionOntologyPayload,
  env: Env = process.env
): Promise<OntologyIngestCounts> {
  if (!ontologyCoreEnabled(env)) {
    return { entitiesUpserted: 0, edgesUpserted: 0, topicsUpserted: 0 };
  }

  const at = payload.timestamp ?? new Date();
  const nowIso = at.toISOString();
  const canonicalDomain: CanonicalLifeDomain = normalizeToCanonicalDomain(payload.categories?.[0]);
  const primaryDomain: OntologyDomain = toOntologyDomain(canonicalDomain);
  const entityIdsByName = new Map<string, EntityId>();
  let entitiesUpserted = 0;
  let edgesUpserted = 0;
  let topicsUpserted = 0;

  for (const raw of payload.entities.slice(0, MAX_ITEMS)) {
    const name = raw.name?.trim();
    if (!name) continue;
    const lowered = name.toLowerCase();
    if (SELF_NAMES.has(lowered)) {
      entityIdsByName.set(lowered, asEntityId('self'));
      continue;
    }
    const type = mapRawEntityType(raw.type || 'artifact');
    const res = await upsertEntity(
      entityStore,
      userId,
      {
        type,
        canonicalName: name,
        domains: [type === 'person' ? 'people' : primaryDomain],
        sourceRefs: [`deep_extraction:${payload.sessionId}`],
        at,
      },
      env
    ).catch(() => null);
    if (res?.ok) {
      entityIdsByName.set(lowered, res.entity.id);
      entitiesUpserted++;
    }
  }

  const resolveOrSelf = (name: string): EntityId | null => {
    const lowered = name.trim().toLowerCase();
    return SELF_NAMES.has(lowered) ? asEntityId('self') : (entityIdsByName.get(lowered) ?? null);
  };

  for (const rel of payload.relationships.slice(0, MAX_ITEMS)) {
    const sourceId = resolveOrSelf(rel.source);
    const targetId = resolveOrSelf(rel.target);
    if (!sourceId || !targetId || sourceId === targetId) continue;
    const strength = Math.max(0.1, Math.min(1, rel.strength ?? 0.7));
    const res = await upsertEdge(
      graphStore,
      userId,
      {
        sourceId,
        targetId,
        predicate: mapRawPredicate(rel.type),
        temporal: buildTemporal(nowIso),
        strength,
        belief: defaultBelief(strength),
        valence: 0,
        domain: primaryDomain,
        supportingClaimIds: [],
        provenance: buildProvenance(nowIso, payload.sessionId),
      },
      env
    ).catch(() => null);
    if (res?.ok) edgesUpserted++;
  }

  for (const cat of (payload.categories ?? []).slice(0, 5)) {
    const label = cat.trim();
    if (!label) continue;
    const initialSalience = parseTopicSalience({
      score: 0.6,
      halfLifeDays: 14,
      lastActivatedAt: nowIso,
      mentionCount: 1,
    });
    const decayed = initialSalience ? computeDecayedTopicSalience(initialSalience, nowIso) : 0.6;
    const avoidance = parseCallerAvoidance({ avoided: false, how: null, setAt: null });
    const res = await upsertTopic(
      graphStore,
      userId,
      {
        slug: label,
        label,
        domain: toOntologyDomain(label),
        ...(initialSalience ? { salience: { ...initialSalience, score: decayed } } : {}),
        ...(avoidance ? { callerAvoidance: avoidance } : {}),
        at,
      },
      env
    ).catch(() => null);
    if (res?.ok) topicsUpserted++;
  }

  log.info({ userId, entitiesUpserted, edgesUpserted, topicsUpserted }, 'Ontology ingest finished');
  return { entitiesUpserted, edgesUpserted, topicsUpserted };
}
