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
import { resolveEntityKey } from '../domain/entity.js';
import { asConceptId, asEntityId } from '../domain/ids.js';
import type { BeliefPosterior, OntologyDomain, ProvenanceSpan } from '../domain/primitives.js';
import type { HyperedgeLifecycle, OntologyEdge, OntologyHyperedge } from '../domain/relationship.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import {
  buildEdge,
  buildHyperedge,
  deriveEdgeId,
  deriveHyperedgeId,
} from '../use-cases/graph-builders.js';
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
  type MappedEntityDraft,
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

interface MapCtx {
  readonly userId: string;
  readonly createdIso: string;
  readonly updatedIso: string;
  readonly provenance: ProvenanceSpan;
  readonly belief: BeliefPosterior;
}

function goalDomainOf(category: string): OntologyDomain {
  const c = category.toLowerCase();
  if (c === 'financial') return 'money';
  if (c === 'health') return 'health';
  if (c === 'career') return 'work';
  if (c === 'relationships') return 'people';
  if (c === 'travel') return 'dates';
  return 'general';
}

function milestoneLifecycle(status: LifeMilestoneRecord['status']): HyperedgeLifecycle {
  if (status === 'completed') return 'happened';
  if (status === 'postponed') return 'postponed';
  if (status === 'in-progress') return 'ongoing';
  if (status === 'planning') return 'upcoming';
  return 'planned';
}

function makeLifeEntity(
  kind: LifeDataRecordInput['kind'],
  id: string,
  name: string,
  domain: OntologyDomain,
  updatedIso: string
): MappedEntityDraft | null {
  const type = kind === 'milestone' ? 'event' : kind === 'budget' ? 'artifact' : 'goal';
  const key = resolveEntityKey(type, name);
  if (!key) return null;
  return {
    id: deriveEntityId(type, `${key}:${id}`), type, canonicalKey: key,
    canonicalName: clipText(name, 120), aliases: [], domains: [domain],
    sensitivity: domain === 'money' || domain === 'health' ? 'let_them_lead' : 'ordinary',
    externalUris: [
      { uri: `uri:voiceai:life_data:${kind}:${id}`, provider: 'voiceai_legacy', linkedAt: updatedIso, confidence: 0.95 },
    ],
    openLabels: [], sourceRefs: [`life_data:${kind}:${id}`],
  };
}

function mapMilestone(m: LifeMilestoneRecord, ctx: MapCtx): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity('milestone', m.id, m.name, 'dates', ctx.updatedIso);
  if (!entity) return null;
  const eventDate = toCalendarDayOrNull(m.targetDate);
  const temporal = makeTemporalWindow({
    validFrom: ctx.createdIso, validTo: m.status === 'completed' ? ctx.updatedIso : null,
    eventDate, recordedAt: ctx.createdIso, lastConfirmedAt: ctx.updatedIso,
  });
  const claimId = deriveMappedClaimId('ld_ms', m.id);
  const claims: MappedClaimProjection[] = [
    {
      id: claimId, userId: ctx.userId, subjectId: entity.id, objectEntityId: null,
      attribute: 'event_state', openPredicate: 'life_milestone',
      value: clipText(`${m.category}:${m.status}`, 200), displayText: clipText(`${m.name} (${m.status})`, 240),
      scope: [], temporal, epistemicState: 'asserted', belief: ctx.belief, provenance: ctx.provenance,
      domain: 'dates', sensitivity: 'ordinary', retractedByUser: false, forgottenAt: null,
      sourceRefs: [`life_data:milestone:${m.id}`],
      metadata: {
        name: m.name, category: m.category, status: m.status,
        budget: m.budget ?? null, notes: clipText(m.notes, 200),
      },
    },
  ];
  if (typeof m.budget === 'number' && Number.isFinite(m.budget) && m.budget > 0) {
    claims.push({
      id: deriveMappedClaimId('ld_msb', m.id), userId: ctx.userId, subjectId: entity.id,
      objectEntityId: null, attribute: 'money_note', openPredicate: 'stated_event_budget',
      value: String(m.budget), displayText: clipText(`Stated budget for ${m.name}: ${m.budget}`, 240),
      scope: ['event_budget'], temporal, epistemicState: 'asserted', belief: ctx.belief,
      provenance: ctx.provenance, domain: 'money', sensitivity: 'let_them_lead',
      retractedByUser: false, forgottenAt: null, sourceRefs: [`life_data:milestone:${m.id}`],
    });
  }
  const conceptId = asConceptId('cnc_core:life_milestone');
  const hyp = buildHyperedge(ctx.userId, deriveHyperedgeId(conceptId, m.name, eventDate ?? ctx.createdIso), {
    eventConceptId: conceptId, trigger: clipText(m.name, 160),
    summary: clipText(`${m.category}: ${m.name} (${m.status})`, 200),
    roles: [{ role: 'agent', entityId: asEntityId('self') }, { role: 'topic', entityId: entity.id }],
    temporal, lifecycle: milestoneLifecycle(m.status),
    affect: { primaryEmotion: null, valence: 0.4, intensity: 0.5 },
    evidenceClaimIds: [claimId], domain: 'dates', belief: ctx.belief, provenance: ctx.provenance,
  }, null);
  return {
    kind: 'milestone', sourceId: m.id, entity, claims, edges: [],
    hyperedges: hyp ? [hyp] : [], rawTransactionDocsCopied: 0,
  };
}

function mapGoal(g: LifeGoalRecord, ctx: MapCtx): LifeDataOntologyProjection | null {
  const domain = goalDomainOf(g.category);
  const entity = makeLifeEntity('goal', g.id, g.title, domain, ctx.updatedIso);
  if (!entity) return null;
  const claimId = deriveMappedClaimId('ld_goal', g.id);
  const temporal = makeTemporalWindow({
    validFrom: toIsoOrFallback(g.startDate, ctx.createdIso),
    validTo: g.status === 'completed' || g.status === 'abandoned' ? ctx.updatedIso : null,
    eventDate: toCalendarDayOrNull(g.targetDate), recordedAt: ctx.createdIso, lastConfirmedAt: ctx.updatedIso,
  });
  const claims: MappedClaimProjection[] = [
    {
      id: claimId, userId: ctx.userId, subjectId: entity.id, objectEntityId: null,
      attribute: 'goal', openPredicate: 'life_goal',
      value: clipText(`${g.status} (${g.progressPercent}%)`, 200),
      displayText: clipText(`${g.title}: ${g.status}`, 240), scope: [g.timeframe], temporal,
      epistemicState: g.status === 'abandoned' ? 'retracted' : 'asserted', belief: ctx.belief,
      provenance: ctx.provenance, domain,
      sensitivity: domain === 'money' || domain === 'health' ? 'let_them_lead' : 'ordinary',
      retractedByUser: g.status === 'abandoned', forgottenAt: null,
      sourceRefs: [`life_data:goal:${g.id}`],
      metadata: {
        title: g.title, description: g.description ?? null, category: g.category,
        timeframe: g.timeframe, status: g.status, progressPercent: g.progressPercent,
        targetValue: g.targetValue ?? null, currentValue: g.currentValue ?? null,
        unit: g.unit ?? null, notes: clipText(g.notes, 200),
      },
    },
  ];
  const edge = buildEdge(ctx.userId, deriveEdgeId(asEntityId('self'), 'commits_to', entity.id), {
    sourceId: asEntityId('self'), targetId: entity.id, predicate: 'commits_to',
    views: ['volitional', 'entity'], temporal,
    strength: Math.max(0.2, Math.min(1, g.progressPercent / 100 || 0.5)),
    belief: ctx.belief, valence: g.status === 'at-risk' ? -0.2 : 0.6, domain,
    supportingClaimIds: [claimId], provenance: ctx.provenance,
  }, null);
  return {
    kind: 'goal', sourceId: g.id, entity, claims,
    edges: edge ? [edge] : [], hyperedges: [], rawTransactionDocsCopied: 0,
  };
}

function mapRetirement(r: RetirementPlanRecord, ctx: MapCtx): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity('retirement', r.id, `Retirement Plan ${r.style}`, 'money', ctx.updatedIso);
  if (!entity) return null;
  const claim: MappedClaimProjection = {
    id: deriveMappedClaimId('ld_ret', r.id), userId: ctx.userId, subjectId: entity.id,
    objectEntityId: null, attribute: 'money_note', openPredicate: 'retirement_plan',
    value: clipText(`targetAge:${r.targetAge} style:${r.style}`, 200),
    displayText: clipText(`Retirement goal at age ${r.targetAge} (${r.style})`, 240),
    scope: ['retirement'],
    temporal: makeTemporalWindow({ validFrom: ctx.createdIso, validTo: null, recordedAt: ctx.createdIso, lastConfirmedAt: ctx.updatedIso }),
    epistemicState: 'asserted', belief: ctx.belief, provenance: ctx.provenance,
    domain: 'money', sensitivity: 'let_them_lead', retractedByUser: false, forgottenAt: null,
    sourceRefs: [`life_data:retirement:${r.id}`],
    metadata: {
      targetAge: r.targetAge, currentAge: r.currentAge, style: r.style,
      monthlyIncomeGoal: r.monthlyIncomeGoal, currentSavings: r.currentSavings,
      savingsProgress: r.savingsProgress,
    },
  };
  return { kind: 'retirement', sourceId: r.id, entity, claims: [claim], edges: [], hyperedges: [], rawTransactionDocsCopied: 0 };
}

function mapBudget(b: MilestoneBudgetRecord, ctx: MapCtx): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity('budget', b.id, b.name, 'money', ctx.updatedIso);
  if (!entity) return null;
  const claim: MappedClaimProjection = {
    id: deriveMappedClaimId('ld_bgt', b.id), userId: ctx.userId, subjectId: entity.id,
    objectEntityId: null, attribute: 'money_note', openPredicate: 'milestone_budget',
    value: clipText(`budget:${b.totalBudget} spent:${b.spent}`, 200),
    displayText: clipText(`Budget ${b.name}: ${b.totalBudget}`, 240), scope: ['stated_budget'],
    temporal: makeTemporalWindow({ validFrom: ctx.createdIso, validTo: null, recordedAt: ctx.createdIso, lastConfirmedAt: ctx.updatedIso }),
    epistemicState: 'asserted', belief: ctx.belief, provenance: ctx.provenance,
    domain: 'money', sensitivity: 'let_them_lead', retractedByUser: false, forgottenAt: null,
    sourceRefs: [`life_data:budget:${b.id}`],
    metadata: {
      name: b.name, totalBudget: b.totalBudget, spent: b.spent,
      remaining: b.remaining, linkedMilestoneId: b.linkedMilestoneId ?? null,
    },
  };
  return { kind: 'budget', sourceId: b.id, entity, claims: [claim], edges: [], hyperedges: [], rawTransactionDocsCopied: 0 };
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
  const ctx: MapCtx = {
    userId, createdIso, updatedIso,
    provenance: makeProvenance({
      speaker: 'caller', sourceKind: 'external_port', utteredAt: updatedIso,
      externalUri: `uri:voiceai:life_data:${input.kind}:${input.record.id}`, kind: 'evidence',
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
