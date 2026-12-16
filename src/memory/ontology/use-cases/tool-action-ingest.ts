/**
 * Pure ontology use-case for recording completed live tool actions directly
 * into `OntologyEntity` + `OntologyEdge` (`ONTOLOGY_CORE=on`).
 *
 * @module memory/ontology/use-cases/tool-action-ingest
 */

import type { Env } from '../../../config/env-flag.js';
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

function projectOntologyDomain(raw: string): OntologyDomain {
  const s = raw.trim().toLowerCase();
  if (/people|person|contact|family|relat|social|comm|telephon/.test(s)) return 'people';
  if (/calen|date|schedul|travel|event/.test(s)) return 'dates';
  if (/health|sleep|well|medic|burnout|capacit/.test(s)) return 'health';
  if (/money|financ|bank|bill|plaid|budget/.test(s)) return 'money';
  if (/habit|goal|routine|learn|practice|growth/.test(s)) return 'practice';
  if (/work|career|project|task|ceo|decis|productiv|email|workflow/.test(s)) return 'work';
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

  const primary = await upsertEntity(
    entityStore,
    userId,
    {
      type: payload.entityType,
      canonicalName: payload.entityName,
      domains: [domain],
      sensitivity: payload.sensitivity ?? 'ordinary',
      sourceRefs: [`live_tool:${payload.toolName}`],
      at,
    },
    env
  ).catch(() => null);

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
        sensitivity: payload.sensitivity ?? 'ordinary',
        supportingClaimIds: [],
        provenance,
      },
      env
    ).catch(() => null);
    if (edgeRes?.ok) edgesUpserted = 1;
  }

  return { entitiesUpserted: 1, edgesUpserted };
}
