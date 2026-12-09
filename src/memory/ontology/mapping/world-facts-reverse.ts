/**
 * Reverse mapper and event/topic builders for `world_facts` <-> ontology.
 *
 * @module memory/ontology/mapping/world-facts-reverse
 */

import type { Env } from '../../../config/env-flag.js';
import { asConceptId, asEntityId, type ClaimId, type EntityId } from '../domain/ids.js';
import type {
  BeliefPosterior,
  BiTemporalWindow,
  OntologyDomain,
  ProvenanceSpan,
  SensitivityTier,
} from '../domain/primitives.js';
import type { HyperedgeLifecycle, OntologyHyperedge } from '../domain/relationship.js';
import type { OntologyTopic } from '../domain/topic.js';
import {
  buildHyperedge,
  buildTopic,
  deriveHyperedgeId,
  deriveTopicId,
} from '../use-cases/graph-builders.js';
import { clipQuotePreview, clipText, ontologyMappersEnabled } from './shared.js';
import type { WorldFactOntologyBundle, WorldFactRecord, WorldFactReverseResult } from './types.js';

export type { WorldFactOntologyBundle, WorldFactReverseResult };

export const AVOID_THREAD_RE = /^avoid:\s*/i;

function inferLifecycle(fact: WorldFactRecord, nowIso: string): HyperedgeLifecycle {
  if (fact.wrong) return 'cancelled';
  if (fact.validTo !== null) return 'happened';
  if (fact.eventDate) {
    const today = nowIso.slice(0, 10);
    if (fact.eventDate < today) return 'happened';
    if (fact.eventDate === today) return 'ongoing';
    return 'upcoming';
  }
  return 'planned';
}

export function buildAvoidedTopic(
  userId: string,
  fact: WorldFactRecord,
  domain: OntologyDomain
): OntologyTopic | null {
  const label = clipText(fact.value.replace(AVOID_THREAD_RE, ''), 120);
  return buildTopic(
    userId,
    deriveTopicId(domain, label.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
    {
      slug: label,
      label,
      domain,
      sensitivity: 'let_them_lead',
      callerAvoidance: {
        avoided: fact.validTo === null && !fact.forgottenAt,
        how: 'caller_avoid_thread',
        setAt: fact.observedAt,
      },
    },
    null,
    fact.observedAt
  );
}

export function buildWorldEventHyperedge(params: {
  readonly userId: string;
  readonly fact: WorldFactRecord;
  readonly subjectId: EntityId;
  readonly claimId: ClaimId;
  readonly eventDate: string | null;
  readonly nowIso: string;
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly temporal: BiTemporalWindow;
  readonly belief: BeliefPosterior;
  readonly provenance: ProvenanceSpan;
}): OntologyHyperedge | null {
  const { userId, fact, subjectId, claimId, eventDate, nowIso } = params;
  const conceptId = asConceptId('cnc_core:world_event');
  const lifecycle = inferLifecycle(fact, nowIso);
  const roles =
    subjectId === asEntityId('self')
      ? [{ role: 'agent' as const, entityId: subjectId }]
      : [
          { role: 'agent' as const, entityId: asEntityId('self') },
          {
            role: 'beneficiary' as const,
            entityId: subjectId,
            ...(fact.relation ? { note: clipText(fact.relation, 160) } : {}),
          },
        ];
  return buildHyperedge(
    userId,
    deriveHyperedgeId(conceptId, fact.value, fact.validFrom),
    {
      eventConceptId: conceptId,
      trigger: clipText(fact.value, 160),
      summary: clipText(`${fact.subject}: ${fact.value}`, 200),
      roles,
      temporal: params.temporal,
      lifecycle,
      affect: { primaryEmotion: null, valence: 0, intensity: 0.3 },
      ...(lifecycle === 'upcoming' && eventDate
        ? {
            cueTrigger: {
              kind: 'date_before',
              fireAt: `${eventDate}T12:00:00.000Z`,
              leadDays: 1,
              firedAt: fact.raisedOn ? `${fact.raisedOn}T12:00:00.000Z` : null,
              cancelledAt: fact.wrong ? fact.observedAt : null,
            },
          }
        : {}),
      evidenceClaimIds: [claimId],
      domain: params.domain,
      sensitivity: params.sensitivity,
      belief: params.belief,
      provenance: params.provenance,
    },
    null
  );
}

/** Reverse mapper: canonical ontology bundle -> lossless `world_facts` `TemporalFact`. */
export function ontologyToWorldFact(
  bundle: WorldFactOntologyBundle,
  env: Env = process.env
): WorldFactReverseResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  const claim = bundle.claim;
  const hyperedge = bundle.eventHyperedge;
  if (!claim && !hyperedge) return { ok: false, reason: 'invalid' };

  const provenance = claim?.provenance ?? hyperedge!.provenance;
  const temporal = claim?.temporal ?? hyperedge!.temporal;
  const belief = claim?.belief ?? hyperedge!.belief;
  const meta = claim?.metadata ?? {};

  const sourceKind: WorldFactRecord['source']['kind'] =
    provenance.sourceKind === 'app_correction'
      ? 'app'
      : provenance.sourceKind === 'after_call_summary'
        ? 'summary'
        : 'turn';
  const quote = clipQuotePreview(provenance.quotePreview);
  const value = bundle.avoidedTopic
    ? `avoid: ${bundle.avoidedTopic.label}`
    : (claim?.value ?? hyperedge!.trigger);
  const attribute = bundle.avoidedTopic ? 'thread' : (claim?.attribute ?? 'event');
  const subjectKey =
    bundle.subjectKind === 'self'
      ? 'self'
      : `${bundle.subjectKind}:${bundle.subjectName.trim().toLowerCase().replace(/\s+/g, ' ')}`;

  return {
    ok: true,
    fact: {
      id: bundle.sourceFactId,
      subject: bundle.subjectName,
      subjectKind: bundle.subjectKind,
      subjectKey,
      ...(bundle.relation ? { relation: bundle.relation } : {}),
      attribute,
      value,
      ...(temporal.eventDate ? { eventDate: temporal.eventDate } : {}),
      ...(typeof meta.since === 'string' ? { since: meta.since } : {}),
      observedAt: provenance.utteredAt,
      validFrom: temporal.validFrom ?? provenance.utteredAt,
      validTo: temporal.validTo,
      confidence: belief.mean,
      source: {
        kind: sourceKind,
        sessionId: provenance.sessionId ?? 'unknown',
        ...(quote ? { quote } : {}),
      },
      ...(provenance.speaker === 'persona'
        ? { by: 'ferni' as const }
        : meta.by === 'caller'
          ? { by: 'caller' as const }
          : {}),
      ...(typeof meta.replacesAttr === 'string'
        ? {
            replaces: {
              attribute: meta.replacesAttr,
              ...(typeof meta.replacesPrior === 'string' ? { priorValue: meta.replacesPrior } : {}),
            },
          }
        : {}),
      ...(typeof meta.supersededBy === 'string' ? { supersededBy: meta.supersededBy } : {}),
      ...(claim?.forgottenAt ? { forgottenAt: claim.forgottenAt } : {}),
      ...(claim?.retractedByUser ? { wrong: true } : {}),
      ...(typeof meta.raisedOn === 'string' ? { raisedOn: meta.raisedOn } : {}),
      ...(typeof meta.raisedAs === 'string' ? { raisedAs: meta.raisedAs } : {}),
      ...(typeof meta.raisedIn === 'string' ? { raisedIn: meta.raisedIn } : {}),
    },
  };
}
