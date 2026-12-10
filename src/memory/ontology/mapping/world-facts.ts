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
import type { OntologyDomain, SensitivityTier } from '../domain/primitives.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import {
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
import type { WorldFactForwardResult, WorldFactRecord } from './types.js';
import {
  AVOID_THREAD_RE,
  buildAvoidedTopic,
  buildWorldEventHyperedge,
  ontologyToWorldFact,
} from './world-facts-reverse.js';

export { ontologyToWorldFact };
export type { WorldFactForwardResult, WorldFactRecord };

const log = createLogger({ module: 'ontology-map-world-facts' });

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
    id: subjectId,
    type: coreType,
    canonicalKey,
    canonicalName: fact.subject.trim(),
    aliases: fact.relation ? [fact.relation.trim()] : [],
    domains: [domain],
    sensitivity,
    externalUris: [
      {
        uri: `uri:voiceai:world_facts:${fact.id}`,
        provider: 'voiceai_legacy',
        linkedAt: fact.observedAt,
        confidence: fact.confidence,
      },
    ],
    openLabels: [],
    sourceRefs: [sourceRef],
  };

  const temporal = makeTemporalWindow({
    validFrom: fact.validFrom,
    validTo: fact.validTo,
    eventDate,
    recordedAt: fact.observedAt,
    supersededAt: fact.validTo,
    lastConfirmedAt: fact.observedAt,
    callerTimeZone: opts.callerTimeZone ?? null,
    temporalCertainty: eventDate ? 'exact' : 'approximate',
  });
  const provenance = makeProvenance({
    speaker: fact.by === 'ferni' ? 'persona' : 'caller',
    sourceKind: sourceKindOf(fact.source.kind),
    sessionId: fact.source.sessionId,
    utteredAt: fact.observedAt,
    quote: fact.source.quote ?? null,
    externalUri: `uri:voiceai:world_facts:${fact.id}`,
    kind: fact.by === 'ferni' ? 'claim' : 'evidence',
  });
  const belief = makeBelief(
    fact.confidence,
    1,
    fact.by === 'ferni' ? 'single_inferred' : 'direct_single'
  );
  const claimId = deriveMappedClaimId('wf', fact.id);
  const avoidedTopic = isAvoided ? buildAvoidedTopic(userId, fact, domain) : null;
  const eventHyperedge = isEvent
    ? buildWorldEventHyperedge({
        userId,
        fact,
        subjectId,
        claimId,
        eventDate,
        nowIso,
        domain,
        sensitivity,
        temporal,
        belief,
        provenance,
      })
    : null;

  const claim: MappedClaimProjection = {
    id: claimId,
    userId,
    subjectId,
    objectEntityId: null,
    attribute: fact.attribute,
    openPredicate: isEvent ? 'world_event' : null,
    value: clipText(fact.value, 240),
    displayText: clipText(`${fact.subject} ${fact.attribute}: ${fact.value}`, 240),
    scope: [],
    temporal,
    epistemicState: fact.wrong ? 'retracted' : fact.validTo !== null ? 'superseded' : 'asserted',
    belief,
    provenance,
    domain,
    sensitivity,
    retractedByUser: fact.wrong === true,
    forgottenAt: fact.forgottenAt ?? null,
    sourceRefs: [sourceRef],
    metadata: {
      subjectKind: fact.subjectKind,
      by: fact.by ?? 'caller',
      since: fact.since ?? null,
      raisedOn: fact.raisedOn ?? null,
      raisedAs: fact.raisedAs ?? null,
      raisedIn: fact.raisedIn ?? null,
      replacesAttr: fact.replaces?.attribute ?? null,
      replacesPrior: fact.replaces?.priorValue ?? null,
      supersededBy: fact.supersededBy ?? null,
    },
  };

  log.debug(
    {
      uid: userId,
      claimId,
      hasEvent: eventHyperedge !== null,
      hasQuote: provenance.quotePreview !== null,
      hasAvoidance: avoidedTopic !== null,
    },
    'Mapped world_facts record to ontology'
  );
  return {
    ok: true,
    bundle: {
      sourceFactId: fact.id,
      subjectKind: fact.subjectKind,
      subjectName: fact.subject.trim(),
      ...(fact.relation ? { relation: fact.relation } : {}),
      entity,
      claim,
      eventHyperedge,
      avoidedTopic,
    },
  };
}
