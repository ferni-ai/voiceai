/**
 * Bidirectional mapper for `LifeDataStore` records (milestones, goals, retirement plans,
 * budgets) <-> canonical ontology entities, hyperedges, volitional edges, and claims.
 *
 * Strictly rejects any payload containing raw financial transaction documents.
 * Gated by `ONTOLOGY_MAPPERS` (off -> zero-read/zero-write no-op).
 * Pure domain/mapping module: zero Firestore imports.
 *
 * @module memory/ontology/mapping/life-data
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { asConceptId, asEntityId } from '../domain/ids.js';
import type { HyperedgeLifecycle } from '../domain/relationship.js';
import { buildHyperedge, deriveHyperedgeId } from '../use-cases/graph-builders.js';
import {
  makeLifeEntity,
  mapBudget,
  mapGoal,
  mapRetirement,
  type LifeDataMapCtx,
} from './life-data-builders.js';
import { ontologyToLifeData } from './life-data-reverse.js';
import {
  clipText,
  deriveMappedClaimId,
  makeBelief,
  makeProvenance,
  makeTemporalWindow,
  ontologyMappersEnabled,
  toCalendarDayOrNull,
  toIsoOrFallback,
  type MappedClaimProjection,
} from './shared.js';
import type {
  LifeDataForwardResult,
  LifeDataOntologyProjection,
  LifeDataRecordInput,
  LifeDataReverseResult,
  LifeGoalRecord,
  LifeMilestoneRecord,
  MilestoneBudgetRecord,
  RetirementPlanRecord,
} from './types.js';

export { ontologyToLifeData };
export type {
  LifeDataForwardResult,
  LifeDataOntologyProjection,
  LifeDataRecordInput,
  LifeDataReverseResult,
  LifeGoalRecord,
  LifeMilestoneRecord,
  MilestoneBudgetRecord,
  RetirementPlanRecord,
};

const log = createLogger({ module: 'ontology-map-life-data' });
const FORBIDDEN_TX_KEYS = new Set([
  'transactions',
  'rawTransactions',
  'plaidTransactions',
  'bankTransactions',
]);

function milestoneLifecycle(status: LifeMilestoneRecord['status']): HyperedgeLifecycle {
  if (status === 'completed') return 'happened';
  if (status === 'postponed') return 'postponed';
  if (status === 'in-progress') return 'ongoing';
  if (status === 'planning') return 'upcoming';
  return 'planned';
}

function mapMilestone(
  m: LifeMilestoneRecord,
  ctx: LifeDataMapCtx
): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity('milestone', m.id, m.name, 'dates', ctx.updatedIso);
  if (!entity) return null;
  const eventDate = toCalendarDayOrNull(m.targetDate);
  const temporal = makeTemporalWindow({
    validFrom: ctx.createdIso,
    validTo: m.status === 'completed' ? ctx.updatedIso : null,
    eventDate,
    recordedAt: ctx.createdIso,
    lastConfirmedAt: ctx.updatedIso,
  });
  const claimId = deriveMappedClaimId('ld_ms', m.id);
  const claims: MappedClaimProjection[] = [
    {
      id: claimId,
      userId: ctx.userId,
      subjectId: entity.id,
      objectEntityId: null,
      attribute: 'event_state',
      openPredicate: 'life_milestone',
      value: clipText(`${m.category}:${m.status}`, 200),
      displayText: clipText(`${m.name} (${m.status})`, 240),
      scope: [],
      temporal,
      epistemicState: 'asserted',
      belief: ctx.belief,
      provenance: ctx.provenance,
      domain: 'dates',
      sensitivity: 'ordinary',
      retractedByUser: false,
      forgottenAt: null,
      sourceRefs: [`life_data:milestone:${m.id}`],
      metadata: {
        name: m.name,
        category: m.category,
        status: m.status,
        budget: m.budget ?? null,
        notes: clipText(m.notes, 200),
      },
    },
  ];
  if (typeof m.budget === 'number' && Number.isFinite(m.budget) && m.budget > 0) {
    claims.push({
      id: deriveMappedClaimId('ld_msb', m.id),
      userId: ctx.userId,
      subjectId: entity.id,
      objectEntityId: null,
      attribute: 'money_note',
      openPredicate: 'stated_event_budget',
      value: String(m.budget),
      displayText: clipText(`Stated budget for ${m.name}: ${m.budget}`, 240),
      scope: ['event_budget'],
      temporal,
      epistemicState: 'asserted',
      belief: ctx.belief,
      provenance: ctx.provenance,
      domain: 'money',
      sensitivity: 'let_them_lead',
      retractedByUser: false,
      forgottenAt: null,
      sourceRefs: [`life_data:milestone:${m.id}`],
    });
  }
  const conceptId = asConceptId('cnc_core:life_milestone');
  const hyp = buildHyperedge(
    ctx.userId,
    deriveHyperedgeId(conceptId, m.name, eventDate ?? ctx.createdIso),
    {
      eventConceptId: conceptId,
      trigger: clipText(m.name, 160),
      summary: clipText(`${m.category}: ${m.name} (${m.status})`, 200),
      roles: [
        { role: 'agent', entityId: asEntityId('self') },
        { role: 'topic', entityId: entity.id },
      ],
      temporal,
      lifecycle: milestoneLifecycle(m.status),
      affect: { primaryEmotion: null, valence: 0.4, intensity: 0.5 },
      evidenceClaimIds: [claimId],
      domain: 'dates',
      belief: ctx.belief,
      provenance: ctx.provenance,
    },
    null
  );
  return {
    kind: 'milestone',
    sourceId: m.id,
    entity,
    claims,
    edges: [],
    hyperedges: hyp ? [hyp] : [],
    rawTransactionDocsCopied: 0,
  };
}

/** Forward mapper: `LifeDataStore` record -> canonical ontology projection (0 raw tx docs). */
export function lifeDataToOntology(
  userId: string,
  input: LifeDataRecordInput,
  env: Env = process.env
): LifeDataForwardResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!userId.trim() || !input.record.id.trim()) return { ok: false, reason: 'invalid' };
  if (Object.keys(input.record).some((k) => FORBIDDEN_TX_KEYS.has(k))) {
    log.warn({ uid: userId, kind: input.kind }, 'Refused raw transaction fields in life_data');
    return { ok: false, reason: 'forbidden_raw_transactions' };
  }

  const nowIso = new Date().toISOString();
  const createdIso = toIsoOrFallback(input.record.createdAt, nowIso);
  const updatedIso = toIsoOrFallback(input.record.updatedAt, createdIso);
  const ctx: LifeDataMapCtx = {
    userId,
    createdIso,
    updatedIso,
    provenance: makeProvenance({
      speaker: 'caller',
      sourceKind: 'external_port',
      utteredAt: updatedIso,
      externalUri: `uri:voiceai:life_data:${input.kind}:${input.record.id}`,
      kind: 'evidence',
    }),
    belief: makeBelief(0.95, 1, 'direct_confirmed'),
  };

  const projection =
    input.kind === 'milestone'
      ? mapMilestone(input.record, ctx)
      : input.kind === 'goal'
        ? mapGoal(input.record, ctx)
        : input.kind === 'retirement'
          ? mapRetirement(input.record, ctx)
          : mapBudget(input.record, ctx);

  if (!projection) return { ok: false, reason: 'invalid' };
  log.debug(
    { uid: userId, kind: input.kind, sourceId: input.record.id, claims: projection.claims.length },
    'Mapped life_data record'
  );
  return { ok: true, projection };
}
