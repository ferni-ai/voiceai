/**
 * Bidirectional mapper between the canonical Activity ledger (`bogle_users/{uid}/activity`,
 * #2959) and ontology commitment entities, volitional `commits_to` edges, and n-ary event
 * hyperedges (with prospective R2 `cueTrigger` and strict callee-speech quarantine).
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero-read/zero-write no-op).
 * Pure domain/mapping module: zero Firestore imports.
 *
 * @module memory/ontology/mapping/activity
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { resolveEntityKey } from '../domain/entity.js';
import { asConceptId, asEntityId, type ExternalUriLink } from '../domain/ids.js';
import type { HyperedgeLifecycle } from '../domain/relationship.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import {
  buildEdge,
  buildHyperedge,
  deriveEdgeId,
  deriveHyperedgeId,
} from '../use-cases/graph-builders.js';
import {
  clipText,
  deriveMappedClaimId,
  makeBelief,
  makeProvenance,
  makeTemporalWindow,
  ontologyMappersEnabled,
  type MappedClaimProjection,
  type MappedEntityDraft,
} from './shared.js';
import type {
  ActivityForwardResult,
  ActivityLedgerKind,
  ActivityLedgerRecord,
  ActivityLedgerState,
  ActivityOntologyProjection,
  ActivityReverseResult,
} from './types.js';

export type {
  ActivityForwardResult,
  ActivityLedgerKind,
  ActivityLedgerRecord,
  ActivityLedgerState,
  ActivityOntologyProjection,
  ActivityReverseResult,
};

const log = createLogger({ module: 'ontology-map-activity' });

function mapActivityLifecycle(state: ActivityLedgerState): HyperedgeLifecycle {
  if (state === 'done' || state === 'failed') return 'happened';
  if (state === 'cancelled') return 'cancelled';
  if (state === 'in_progress') return 'ongoing';
  if (state === 'scheduled' || state === 'confirmed') return 'upcoming';
  return 'planned';
}

/** Forward mapper: Activity ledger record (#2959) -> ontology entities, edge & hyperedge. */
export function activityToOntology(
  userId: string,
  activity: ActivityLedgerRecord,
  env: Env = process.env
): ActivityForwardResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!userId.trim() || !activity.id.trim() || !activity.subject.name.trim()) {
    return { ok: false, reason: 'invalid' };
  }

  const subjectKey = resolveEntityKey('person', activity.subject.name);
  const commitmentTitle = `${activity.kind} ${activity.subject.name}`;
  const commitmentKey = resolveEntityKey('commitment', `${commitmentTitle} ${activity.id}`);
  if (!subjectKey || !commitmentKey) return { ok: false, reason: 'invalid' };

  const subjectId = deriveEntityId('person', subjectKey);
  const commitmentId = deriveEntityId('commitment', commitmentKey);
  const selfId = asEntityId('self');
  const activityUri = `uri:voiceai:activity:${activity.id}`;

  const subjectExternalUris: ExternalUriLink[] = activity.subject.contactId
    ? [{ uri: `uri:contacts:${activity.subject.contactId}`, provider: 'contacts', linkedAt: activity.updatedAt, confidence: 0.95 }]
    : [];

  const subjectEntity: MappedEntityDraft = {
    id: subjectId, type: 'person', canonicalKey: subjectKey,
    canonicalName: clipText(activity.subject.name, 100),
    aliases: activity.subject.relationship ? [activity.subject.relationship] : [],
    domains: ['people'], sensitivity: 'ordinary', externalUris: subjectExternalUris,
    openLabels: [], sourceRefs: [`activity:${activity.id}`],
  };
  const commitmentEntity: MappedEntityDraft = {
    id: commitmentId, type: 'commitment', canonicalKey: commitmentKey,
    canonicalName: clipText(commitmentTitle, 120), aliases: [], domains: ['work'],
    sensitivity: 'ordinary',
    externalUris: [{ uri: activityUri, provider: 'voiceai_legacy', linkedAt: activity.updatedAt, confidence: 1 }],
    openLabels: [], sourceRefs: [`activity:${activity.id}`],
  };

  const closed = activity.state === 'done' || activity.state === 'failed' || activity.state === 'cancelled';
  const temporal = makeTemporalWindow({
    validFrom: activity.asked.at,
    validTo: closed ? activity.updatedAt : null,
    eventDate: activity.scheduledFor ? activity.scheduledFor.slice(0, 10) : null,
    recordedAt: activity.createdAt,
    supersededAt: closed ? activity.updatedAt : null,
    lastConfirmedAt: activity.updatedAt,
    temporalCertainty: 'exact',
  });
  const provenance = makeProvenance({
    speaker: 'caller', sourceKind: 'live_tool', sessionId: activity.asked.sessionId,
    utteredAt: activity.asked.at, quote: activity.asked.words ?? null,
    externalUri: activityUri, kind: 'evidence',
  });
  const belief = makeBelief(0.95, activity.revision, 'direct_confirmed');
  const evidenceClaimId = deriveMappedClaimId('act', activity.id);

  const commitEdge = buildEdge(userId, deriveEdgeId(selfId, 'commits_to', commitmentId, activity.kind), {
    sourceId: selfId, targetId: commitmentId, predicate: 'commits_to', qualifier: activity.kind,
    views: ['volitional', 'entity'], temporal, strength: closed ? 0.3 : 0.9, belief,
    valence: activity.state === 'failed' ? -0.3 : 0.4, domain: 'work',
    supportingClaimIds: [evidenceClaimId], provenance,
  }, null);

  const conceptId = asConceptId(`cnc_core:activity_${activity.kind}`);
  const hyperedge = buildHyperedge(userId, deriveHyperedgeId(conceptId, activity.id, activity.asked.at), {
    eventConceptId: conceptId,
    trigger: clipText(`${activity.kind}:${activity.subject.name}`, 160),
    summary: clipText(
      activity.outcome?.summary ?? activity.asked.words ?? `${activity.kind} ${activity.subject.name}`,
      200
    ),
    roles: [
      { role: 'agent', entityId: selfId },
      {
        role: 'beneficiary', entityId: subjectId,
        ...(activity.subject.relationship ? { note: clipText(activity.subject.relationship, 160) } : {}),
      },
      { role: 'triggered_commitment', entityId: commitmentId },
    ],
    temporal, lifecycle: mapActivityLifecycle(activity.state),
    affect: { primaryEmotion: null, valence: 0, intensity: 0.25 },
    ...(activity.scheduledFor && !closed
      ? { cueTrigger: { kind: 'date_before', fireAt: activity.scheduledFor, firedAt: null, cancelledAt: null } }
      : {}),
    evidenceClaimIds: [evidenceClaimId], domain: 'work', belief, provenance,
  }, null);

  if (!commitEdge || !hyperedge) return { ok: false, reason: 'invalid' };

  const quarantinedCalleeClaim: MappedClaimProjection | null = activity.outcome?.theySaid
    ? {
        id: deriveMappedClaimId('act_callee', activity.id), userId, subjectId,
        objectEntityId: commitmentId, attribute: 'event_state',
        openPredicate: 'callee_reported_speech', value: clipText(activity.outcome.theySaid, 240),
        displayText: clipText(activity.outcome.theySaid, 240), scope: [`errand:${activity.id}`],
        temporal, epistemicState: 'quarantined', belief: makeBelief(0.5, 1, 'single_inferred'),
        provenance: makeProvenance({
          speaker: 'callee', sourceKind: 'live_tool', sessionId: activity.asked.sessionId,
          utteredAt: activity.updatedAt, quote: activity.outcome.theySaid,
          externalUri: activityUri, kind: 'claim',
        }),
        domain: 'work', sensitivity: 'ordinary', retractedByUser: false, forgottenAt: null,
        sourceRefs: [`activity:${activity.id}`],
      }
    : null;

  log.debug(
    { uid: userId, activityId: activity.id, kind: activity.kind, state: activity.state, hasCalleeQuarantine: quarantinedCalleeClaim !== null },
    'Mapped activity record to ontology'
  );
  return {
    ok: true,
    projection: {
      activityId: activity.id, kind: activity.kind, state: activity.state,
      subjectEntity, commitmentEntity, commitEdge, hyperedge, quarantinedCalleeClaim,
      metadata: {
        source: activity.source, revision: activity.revision,
        ...(activity.reason ? { reason: activity.reason } : {}),
        links: { ...activity.links }, subjectName: activity.subject.name,
        ...(activity.subject.contactId ? { contactId: activity.subject.contactId } : {}),
        ...(activity.subject.relationship ? { relationship: activity.subject.relationship } : {}),
        askedSessionId: activity.asked.sessionId, askedAt: activity.asked.at,
        ...(activity.asked.words ? { askedWords: activity.asked.words } : {}),
        ...(activity.outcome ? { outcomeStatus: activity.outcome.status } : {}),
        ...(activity.outcome?.summary ? { outcomeSummary: activity.outcome.summary } : {}),
        ...(activity.outcome ? { outcomeActionItems: [...activity.outcome.actionItems] } : {}),
        createdAt: activity.createdAt, updatedAt: activity.updatedAt,
      },
    },
  };
}

/** Reverse mapper: ontology activity projection -> `ActivityLedgerRecord`. */
export function ontologyToActivity(
  projection: ActivityOntologyProjection,
  env: Env = process.env
): ActivityReverseResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  const m = projection.metadata;
  const scheduledFor = projection.hyperedge.cueTrigger?.fireAt ?? undefined;
  const theySaid = projection.quarantinedCalleeClaim?.value;
  const outcome = m.outcomeStatus
    ? {
        status: m.outcomeStatus,
        ...(m.outcomeSummary ? { summary: m.outcomeSummary } : {}),
        ...(theySaid ? { theySaid } : {}),
        actionItems: [...(m.outcomeActionItems ?? [])],
      }
    : undefined;

  return {
    ok: true,
    activity: {
      id: projection.activityId, v: 1, kind: projection.kind,
      subject: {
        name: m.subjectName,
        ...(m.contactId ? { contactId: m.contactId } : {}),
        ...(m.relationship ? { relationship: m.relationship } : {}),
      },
      asked: {
        at: m.askedAt, sessionId: m.askedSessionId,
        ...(m.askedWords ? { words: m.askedWords } : {}),
      },
      state: projection.state,
      ...(m.reason ? { reason: m.reason } : {}),
      ...(scheduledFor ? { scheduledFor } : {}),
      ...(outcome ? { outcome } : {}),
      links: { ...m.links }, source: m.source, revision: m.revision,
      createdAt: m.createdAt, updatedAt: m.updatedAt,
    },
  };
}
