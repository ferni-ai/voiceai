/**
 * Bidirectional mapper for `bogle_users/{uid}/world_facts` (`TemporalFact`) <->
 * canonical ontology entities, claims, event hyperedges, and avoided topics.
 *
 * Retains BOTH dated/undated events as `OntologyHyperedge` frames AND verbatim
 * `source.quote` via `ProvenanceSpan`. Gated by `ONTOLOGY_MAPPERS` (off -> no-op).
 * Pure domain/mapping module: zero Firestore imports.
 *
 * @module memory/ontology/mapping/world-facts
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { resolveEntityKey, type CoreEntityType } from '../domain/entity.js';
import { asConceptId, asEntityId } from '../domain/ids.js';
import type { OntologyDomain, SensitivityTier } from '../domain/primitives.js';
import type { HyperedgeLifecycle, OntologyHyperedge } from '../domain/relationship.js';
import type { OntologyTopic } from '../domain/topic.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import {
  buildHyperedge,
  buildTopic,
  deriveHyperedgeId,
  deriveTopicId,
} from '../use-cases/graph-builders.js';
import {
  clipQuotePreview,
  clipText,
  deriveMappedClaimId,
  makeBelief,
  makeProvenance,
  makeTemporalWindow,
  ontologyMappersEnabled,
  toCalendarDayOrNull,
  type MappedClaimProjection,
  type MappedEntityDraft,
} from './shared.js';
import type {
  WorldFactForwardResult,
  WorldFactOntologyBundle,
  WorldFactRecord,
  WorldFactReverseResult,
} from './types.js';

export type {
  WorldFactForwardResult,
  WorldFactOntologyBundle,
  WorldFactRecord,
  WorldFactReverseResult,
};

const log = createLogger({ module: 'ontology-map-world-facts' });
const AVOID_THREAD_RE = /^avoid:\s*/i;

function mapSubjectKind(kind: WorldFactRecord['subjectKind']): CoreEntityType {
  if (kind === 'self') return 'self';
  if (kind === 'person') return 'person';
  if (kind === 'goal') return 'goal';
  return 'event';
}

function inferDomain(attribute: string, eventDate: string | null): OntologyDomain {
  const attr = attribute.trim().toLowerCase();
  if (attr === 'health') return 'health';
  if (attr === 'money' || attr === 'budget' || attr === 'debt') return 'money';
  if (attr === 'job' || attr === 'role' || attr === 'work') return 'work';
  if (attr === 'event' || eventDate !== null) return 'dates';
  if (attr === 'relationship' || attr === 'relation') return 'people';
  return 'general';
}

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

const sourceKindOf = (kind: WorldFactRecord['source']['kind']) =>
  kind === 'app'
    ? ('app_correction' as const)
    : kind === 'summary'
      ? ('after_call_summary' as const)
      : ('voice_turn' as const);

/** Forward mapper: `world_facts` `TemporalFact` -> ontology entity + claim/event/topic. */
export function worldFactToOntology(
  userId: string,
  fact: WorldFactRecord,
  opts: { readonly now?: Date; readonly callerTimeZone?: string | null } = {},
  env: Env = process.env
): WorldFactForwardResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!userId.trim() || !fact.id.trim() || !fact.subject.trim() || !fact.value.trim()) {
    return { ok: false, reason: 'invalid' };
  }

  const nowIso = (opts.now ?? new Date()).toISOString();
  const coreType = mapSubjectKind(fact.subjectKind);
  const canonicalKey = resolveEntityKey(coreType, fact.subject);
  if (!canonicalKey) return { ok: false, reason: 'invalid' };

  const subjectId = deriveEntityId(coreType, canonicalKey);
  const eventDate = toCalendarDayOrNull(fact.eventDate);
  const isAvoided = fact.attribute === 'thread' && AVOID_THREAD_RE.test(fact.value);
  const isEvent = fact.attribute === 'event' || eventDate !== null;
  const domain = inferDomain(fact.attribute, eventDate);
  const sensitivity: SensitivityTier =
    isAvoided || domain === 'health' || domain === 'money' ? 'let_them_lead' : 'ordinary';
  const sourceRef = `world_facts:${fact.id}`;

  const entity: MappedEntityDraft = {
    id: subjectId, type: coreType, canonicalKey, canonicalName: fact.subject.trim(),
    aliases: fact.relation ? [fact.relation.trim()] : [], domains: [domain], sensitivity,
    externalUris: [
      { uri: `uri:voiceai:world_facts:${fact.id}`, provider: 'voiceai_legacy', linkedAt: fact.observedAt, confidence: fact.confidence },
    ],
    openLabels: [], sourceRefs: [sourceRef],
  };

  const temporal = makeTemporalWindow({
    validFrom: fact.validFrom, validTo: fact.validTo, eventDate, recordedAt: fact.observedAt,
    supersededAt: fact.validTo, lastConfirmedAt: fact.observedAt,
    callerTimeZone: opts.callerTimeZone ?? null,
    temporalCertainty: eventDate ? 'exact' : 'approximate',
  });
  const provenance = makeProvenance({
    speaker: fact.by === 'ferni' ? 'persona' : 'caller',
    sourceKind: sourceKindOf(fact.source.kind), sessionId: fact.source.sessionId,
    utteredAt: fact.observedAt, quote: fact.source.quote ?? null,
    externalUri: `uri:voiceai:world_facts:${fact.id}`,
    kind: fact.by === 'ferni' ? 'claim' : 'evidence',
  });
  const belief = makeBelief(
    fact.confidence, 1, fact.by === 'ferni' ? 'single_inferred' : 'direct_single'
  );
  const claimId = deriveMappedClaimId('wf', fact.id);

  let avoidedTopic: OntologyTopic | null = null;
  if (isAvoided) {
    const label = clipText(fact.value.replace(AVOID_THREAD_RE, ''), 120);
    avoidedTopic = buildTopic(userId, deriveTopicId(domain, label.toLowerCase().replace(/[^a-z0-9]+/g, '-')), {
      slug: label, label, domain, sensitivity: 'let_them_lead',
      callerAvoidance: { avoided: fact.validTo === null && !fact.forgottenAt, how: 'caller_avoid_thread', setAt: fact.observedAt },
    }, null, fact.observedAt);
  }

  let eventHyperedge: OntologyHyperedge | null = null;
  if (isEvent) {
    const conceptId = asConceptId('cnc_core:world_event');
    const lifecycle = inferLifecycle(fact, nowIso);
    const roles = subjectId === asEntityId('self')
      ? [{ role: 'agent' as const, entityId: subjectId }]
      : [
          { role: 'agent' as const, entityId: asEntityId('self') },
          { role: 'beneficiary' as const, entityId: subjectId, ...(fact.relation ? { note: clipText(fact.relation, 160) } : {}) },
        ];
    eventHyperedge = buildHyperedge(userId, deriveHyperedgeId(conceptId, fact.value, fact.validFrom), {
      eventConceptId: conceptId, trigger: clipText(fact.value, 160),
      summary: clipText(`${fact.subject}: ${fact.value}`, 200), roles, temporal, lifecycle,
      affect: { primaryEmotion: null, valence: 0, intensity: 0.3 },
      ...(lifecycle === 'upcoming' && eventDate
        ? {
            cueTrigger: {
              kind: 'date_before', fireAt: `${eventDate}T12:00:00.000Z`, leadDays: 1,
              firedAt: fact.raisedOn ? `${fact.raisedOn}T12:00:00.000Z` : null,
              cancelledAt: fact.wrong ? fact.observedAt : null,
            },
          }
        : {}),
      evidenceClaimIds: [claimId], domain, sensitivity, belief, provenance,
    }, null);
  }

  const claim: MappedClaimProjection = {
    id: claimId, userId, subjectId, objectEntityId: null, attribute: fact.attribute,
    openPredicate: isEvent ? 'world_event' : null, value: clipText(fact.value, 240),
    displayText: clipText(`${fact.subject} ${fact.attribute}: ${fact.value}`, 240),
    scope: [], temporal,
    epistemicState: fact.wrong ? 'retracted' : fact.validTo !== null ? 'superseded' : 'asserted',
    belief, provenance, domain, sensitivity, retractedByUser: fact.wrong === true,
    forgottenAt: fact.forgottenAt ?? null, sourceRefs: [sourceRef],
    metadata: {
      subjectKind: fact.subjectKind, by: fact.by ?? 'caller', since: fact.since ?? null,
      raisedOn: fact.raisedOn ?? null, raisedAs: fact.raisedAs ?? null, raisedIn: fact.raisedIn ?? null,
      replacesAttr: fact.replaces?.attribute ?? null, replacesPrior: fact.replaces?.priorValue ?? null,
      supersededBy: fact.supersededBy ?? null,
    },
  };

  log.debug(
    { uid: userId, claimId, hasEvent: eventHyperedge !== null, hasQuote: provenance.quotePreview !== null, hasAvoidance: avoidedTopic !== null },
    'Mapped world_facts record to ontology'
  );
  return {
    ok: true,
    bundle: {
      sourceFactId: fact.id, subjectKind: fact.subjectKind, subjectName: fact.subject.trim(),
      ...(fact.relation ? { relation: fact.relation } : {}),
      entity, claim, eventHyperedge, avoidedTopic,
    },
  };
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
      id: bundle.sourceFactId, subject: bundle.subjectName, subjectKind: bundle.subjectKind, subjectKey,
      ...(bundle.relation ? { relation: bundle.relation } : {}),
      attribute, value,
      ...(temporal.eventDate ? { eventDate: temporal.eventDate } : {}),
      ...(typeof meta.since === 'string' ? { since: meta.since } : {}),
      observedAt: provenance.utteredAt, validFrom: temporal.validFrom ?? provenance.utteredAt,
      validTo: temporal.validTo, confidence: belief.mean,
      source: { kind: sourceKind, sessionId: provenance.sessionId ?? 'unknown', ...(quote ? { quote } : {}) },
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
