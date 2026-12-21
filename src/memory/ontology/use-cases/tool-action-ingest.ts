/**
 * Pure ontology use-case for recording completed live tool actions directly
 * into `OntologyEntity` + `OntologyEdge` (`ONTOLOGY_CORE=on`).
 *
 * @module memory/ontology/use-cases/tool-action-ingest
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { CoreEntityType } from '../domain/entity.js';
import {
  asEntityId,
  type BeliefPosterior,
  type BiTemporalWindow,
  type EntityId,
  type OntologyDomain,
  type ProvenanceSpan,
  type SensitivityTier,
} from '../domain/primitives.js';
import type { BinaryPredicate } from '../domain/relationship.js';
import type { OntologyGraphStore } from '../ports/graph-store.js';
import type { OntologyEntityStore } from '../ports/ontology-store.js';
import { ontologyCoreEnabled } from './entity-redirect.js';
import { upsertEntity } from './entity-writer.js';
import { upsertEdge } from './graph-writer.js';

export interface ToolActionOntologyPayload {
  readonly toolName: string;
  readonly toolDomain: string;
  readonly entityType: CoreEntityType;
  readonly entityName: string;
  readonly predicate?: BinaryPredicate;
  readonly eventDate?: string | null;
  readonly sensitivity?: SensitivityTier;
  readonly sessionId?: string | null;
  readonly at?: Date;
}

const log = createLogger({ module: 'tool-action-ingest' });

const PEOPLE_DOMAIN_RE = /people|person|contact|family|relat|social|comm|telephon/;
const DATES_DOMAIN_RE = /calen|date|schedul|travel|event/;
const HEALTH_DOMAIN_RE = /health|sleep|well|medic|burnout|capacit/;
const MONEY_DOMAIN_RE = /money|financ|bank|bill|plaid|budget/;
const PRACTICE_DOMAIN_RE = /habit|goal|routine|learn|practice|growth/;
const WORK_DOMAIN_RE = /work|career|project|task|ceo|decis|productiv|email|workflow/;

function projectOntologyDomain(raw: string): OntologyDomain {
  const s = raw.trim().toLowerCase();
  if (PEOPLE_DOMAIN_RE.test(s)) return 'people';
  if (DATES_DOMAIN_RE.test(s)) return 'dates';
  if (HEALTH_DOMAIN_RE.test(s)) return 'health';
  if (MONEY_DOMAIN_RE.test(s)) return 'money';
  if (PRACTICE_DOMAIN_RE.test(s)) return 'practice';
  if (WORK_DOMAIN_RE.test(s)) return 'work';
  return 'general';
}

export async function ingestToolActionToOntology(
  entityStore: OntologyEntityStore,
  graphStore: OntologyGraphStore,
  userId: string,
  payload: ToolActionOntologyPayload,
  env: Env = process.env
): Promise<{ readonly entitiesUpserted: number; readonly edgesUpserted: number }> {
  if (!ontologyCoreEnabled(env)) return { entitiesUpserted: 0, edgesUpserted: 0 };

  const at = payload.at ?? new Date();
  const nowIso = at.toISOString();
  const domain = projectOntologyDomain(payload.toolDomain);
  const sensitivity: SensitivityTier =
    payload.sensitivity ??
    (domain === 'health' || domain === 'money' ? 'private_sensitive' : 'ordinary');

  const primary = await upsertEntity(
    entityStore,
    userId,
    {
      type: payload.entityType,
      canonicalName: payload.entityName,
      domains: [domain],
      sensitivity,
      sourceRefs: [`live_tool:${payload.toolName}`],
      at,
    },
    env
  ).catch((err) => {
    log.warn(
      { toolName: payload.toolName, error: String(err) },
      'Ontology entity writeback failed'
    );
    return null;
  });

  if (!primary?.ok) return { entitiesUpserted: 0, edgesUpserted: 0 };

  let edgesUpserted = 0;
  const sourceId: EntityId = asEntityId('self');
  const targetId: EntityId = primary.entity.id;

  if (payload.predicate && sourceId !== targetId) {
    const temporal: BiTemporalWindow = {
      validFrom: nowIso,
      validTo: null,
      eventDate: payload.eventDate ?? null,
      recordedAt: nowIso,
      supersededAt: null,
      lastConfirmedAt: nowIso,
      callerTimeZone: null,
      temporalCertainty: payload.eventDate ? 'exact' : 'approximate',
    };
    const belief: BeliefPosterior = {
      mean: 0.92,
      variance: 0.04,
      observationCount: 1,
      calibrationBucket: 'direct_single',
    };
    const provenance: ProvenanceSpan = {
      speaker: 'caller',
      personaId: 'ferni',
      sourceKind: 'live_tool',
      sessionId: payload.sessionId ?? null,
      turnId: null,
      utteredAt: nowIso,
      charSpan: null,
      quoteHash: null,
      quotePreview: null,
      externalUri: `tool://${payload.toolDomain}/${payload.toolName}`,
      kind: 'evidence',
    };
    const edgeRes = await upsertEdge(
      graphStore,
      userId,
      {
        sourceId,
        targetId,
        predicate: payload.predicate,
        temporal,
        strength: 0.9,
        belief,
        valence: 0,
        domain,
        sensitivity,
        supportingClaimIds: [],
        provenance,
      },
      env
    ).catch((err) => {
      log.warn(
        { toolName: payload.toolName, error: String(err) },
        'Ontology edge writeback failed'
      );
      return null;
    });
    if (edgeRes?.ok) edgesUpserted = 1;
  }

  return { entitiesUpserted: 1, edgesUpserted };
}
