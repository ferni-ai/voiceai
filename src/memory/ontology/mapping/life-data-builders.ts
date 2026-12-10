/**
 * Entity and record projection builders for the `LifeDataStore` mapper.
 *
 * @module memory/ontology/mapping/life-data-builders
 */

import { resolveEntityKey } from '../domain/entity.js';
import { asEntityId } from '../domain/ids.js';
import type { BeliefPosterior, OntologyDomain, ProvenanceSpan } from '../domain/primitives.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import { buildEdge, deriveEdgeId } from '../use-cases/graph-builders.js';
import {
  clipText,
  deriveMappedClaimId,
  makeTemporalWindow,
  toCalendarDayOrNull,
  toIsoOrFallback,
  type MappedClaimProjection,
  type MappedEntityDraft,
} from './shared.js';
import type {
  LifeDataOntologyProjection,
  LifeDataRecordInput,
  LifeGoalRecord,
  MilestoneBudgetRecord,
  RetirementPlanRecord,
} from './types.js';

export interface LifeDataMapCtx {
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

export function makeLifeEntity(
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
    id: deriveEntityId(type, `${key}:${id}`),
    type,
    canonicalKey: key,
    canonicalName: clipText(name, 120),
    aliases: [],
    domains: [domain],
    sensitivity: domain === 'money' || domain === 'health' ? 'let_them_lead' : 'ordinary',
    externalUris: [
      {
        uri: `uri:voiceai:life_data:${kind}:${id}`,
        provider: 'voiceai_legacy',
        linkedAt: updatedIso,
        confidence: 0.95,
      },
    ],
    openLabels: [],
    sourceRefs: [`life_data:${kind}:${id}`],
  };
}

export function mapGoal(g: LifeGoalRecord, ctx: LifeDataMapCtx): LifeDataOntologyProjection | null {
  const domain = goalDomainOf(g.category);
  const entity = makeLifeEntity('goal', g.id, g.title, domain, ctx.updatedIso);
  if (!entity) return null;
  const claimId = deriveMappedClaimId('ld_goal', g.id);
  const temporal = makeTemporalWindow({
    validFrom: toIsoOrFallback(g.startDate, ctx.createdIso),
    validTo: g.status === 'completed' || g.status === 'abandoned' ? ctx.updatedIso : null,
    eventDate: toCalendarDayOrNull(g.targetDate),
    recordedAt: ctx.createdIso,
    lastConfirmedAt: ctx.updatedIso,
  });
  const claims: MappedClaimProjection[] = [
    {
      id: claimId,
      userId: ctx.userId,
      subjectId: entity.id,
      objectEntityId: null,
      attribute: 'goal',
      openPredicate: 'life_goal',
      value: clipText(`${g.status} (${g.progressPercent}%)`, 200),
      displayText: clipText(`${g.title}: ${g.status}`, 240),
      scope: [g.timeframe],
      temporal,
      epistemicState: g.status === 'abandoned' ? 'retracted' : 'asserted',
      belief: ctx.belief,
      provenance: ctx.provenance,
      domain,
      sensitivity: domain === 'money' || domain === 'health' ? 'let_them_lead' : 'ordinary',
      retractedByUser: g.status === 'abandoned',
      forgottenAt: null,
      sourceRefs: [`life_data:goal:${g.id}`],
      metadata: {
        title: g.title,
        description: g.description ?? null,
        category: g.category,
        timeframe: g.timeframe,
        status: g.status,
        progressPercent: g.progressPercent,
        targetValue: g.targetValue ?? null,
        currentValue: g.currentValue ?? null,
        unit: g.unit ?? null,
        notes: clipText(g.notes, 200),
      },
    },
  ];
  const edge = buildEdge(
    ctx.userId,
    deriveEdgeId(asEntityId('self'), 'commits_to', entity.id),
    {
      sourceId: asEntityId('self'),
      targetId: entity.id,
      predicate: 'commits_to',
      views: ['volitional', 'entity'],
      temporal,
      strength: Math.max(0.2, Math.min(1, g.progressPercent / 100 || 0.5)),
      belief: ctx.belief,
      valence: g.status === 'at-risk' ? -0.2 : 0.6,
      domain,
      supportingClaimIds: [claimId],
      provenance: ctx.provenance,
    },
    null
  );
  return {
    kind: 'goal',
    sourceId: g.id,
    entity,
    claims,
    edges: edge ? [edge] : [],
    hyperedges: [],
    rawTransactionDocsCopied: 0,
  };
}

export function mapRetirement(
  r: RetirementPlanRecord,
  ctx: LifeDataMapCtx
): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity(
    'retirement',
    r.id,
    `Retirement Plan ${r.style}`,
    'money',
    ctx.updatedIso
  );
  if (!entity) return null;
  const claim: MappedClaimProjection = {
    id: deriveMappedClaimId('ld_ret', r.id),
    userId: ctx.userId,
    subjectId: entity.id,
    objectEntityId: null,
    attribute: 'money_note',
    openPredicate: 'retirement_plan',
    value: clipText(`targetAge:${r.targetAge} style:${r.style}`, 200),
    displayText: clipText(`Retirement goal at age ${r.targetAge} (${r.style})`, 240),
    scope: ['retirement'],
    temporal: makeTemporalWindow({
      validFrom: ctx.createdIso,
      validTo: null,
      recordedAt: ctx.createdIso,
      lastConfirmedAt: ctx.updatedIso,
    }),
    epistemicState: 'asserted',
    belief: ctx.belief,
    provenance: ctx.provenance,
    domain: 'money',
    sensitivity: 'let_them_lead',
    retractedByUser: false,
    forgottenAt: null,
    sourceRefs: [`life_data:retirement:${r.id}`],
    metadata: {
      targetAge: r.targetAge,
      currentAge: r.currentAge,
      style: r.style,
      monthlyIncomeGoal: r.monthlyIncomeGoal,
      currentSavings: r.currentSavings,
      savingsProgress: r.savingsProgress,
    },
  };
  return {
    kind: 'retirement',
    sourceId: r.id,
    entity,
    claims: [claim],
    edges: [],
    hyperedges: [],
    rawTransactionDocsCopied: 0,
  };
}

export function mapBudget(
  b: MilestoneBudgetRecord,
  ctx: LifeDataMapCtx
): LifeDataOntologyProjection | null {
  const entity = makeLifeEntity('budget', b.id, b.name, 'money', ctx.updatedIso);
  if (!entity) return null;
  const claim: MappedClaimProjection = {
    id: deriveMappedClaimId('ld_bgt', b.id),
    userId: ctx.userId,
    subjectId: entity.id,
    objectEntityId: null,
    attribute: 'money_note',
    openPredicate: 'milestone_budget',
    value: clipText(`budget:${b.totalBudget} spent:${b.spent}`, 200),
    displayText: clipText(`Budget ${b.name}: ${b.totalBudget}`, 240),
    scope: ['stated_budget'],
    temporal: makeTemporalWindow({
      validFrom: ctx.createdIso,
      validTo: null,
      recordedAt: ctx.createdIso,
      lastConfirmedAt: ctx.updatedIso,
    }),
    epistemicState: 'asserted',
    belief: ctx.belief,
    provenance: ctx.provenance,
    domain: 'money',
    sensitivity: 'let_them_lead',
    retractedByUser: false,
    forgottenAt: null,
    sourceRefs: [`life_data:budget:${b.id}`],
    metadata: {
      name: b.name,
      totalBudget: b.totalBudget,
      spent: b.spent,
      remaining: b.remaining,
      linkedMilestoneId: b.linkedMilestoneId ?? null,
    },
  };
  return {
    kind: 'budget',
    sourceId: b.id,
    entity,
    claims: [claim],
    edges: [],
    hyperedges: [],
    rawTransactionDocsCopied: 0,
  };
}
