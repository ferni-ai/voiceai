/**
 * Reverse mapper and projection helpers for the Activity ledger (#2959) <-> ontology mapper.
 *
 * @module memory/ontology/mapping/activity-helpers
 */

import type { Env } from '../../../config/env-flag.js';
import type { EntityId, ExternalUriLink } from '../domain/ids.js';
import type { BiTemporalWindow } from '../domain/primitives.js';
import {
  clipText,
  deriveMappedClaimId,
  makeBelief,
  makeProvenance,
  ontologyMappersEnabled,
  type MappedClaimProjection,
  type MappedEntityDraft,
} from './shared.js';
import type {
  ActivityLedgerRecord,
  ActivityOntologyProjection,
  ActivityReverseResult,
} from './types.js';

export function buildActivityEntities(
  activity: ActivityLedgerRecord,
  ids: {
    readonly subjectId: EntityId;
    readonly subjectKey: string;
    readonly commitmentId: EntityId;
    readonly commitmentKey: string;
    readonly commitmentTitle: string;
    readonly activityUri: string;
  }
): { readonly subjectEntity: MappedEntityDraft; readonly commitmentEntity: MappedEntityDraft } {
  const subjectExternalUris: ExternalUriLink[] = activity.subject.contactId
    ? [
        {
          uri: `uri:contacts:${activity.subject.contactId}`,
          provider: 'contacts',
          linkedAt: activity.updatedAt,
          confidence: 0.95,
        },
      ]
    : [];

  return {
    subjectEntity: {
      id: ids.subjectId,
      type: 'person',
      canonicalKey: ids.subjectKey,
      canonicalName: clipText(activity.subject.name, 100),
      aliases: activity.subject.relationship ? [activity.subject.relationship] : [],
      domains: ['people'],
      sensitivity: 'ordinary',
      externalUris: subjectExternalUris,
      openLabels: [],
      sourceRefs: [`activity:${activity.id}`],
    },
    commitmentEntity: {
      id: ids.commitmentId,
      type: 'commitment',
      canonicalKey: ids.commitmentKey,
      canonicalName: clipText(ids.commitmentTitle, 120),
      aliases: [],
      domains: ['work'],
      sensitivity: 'ordinary',
      externalUris: [
        {
          uri: ids.activityUri,
          provider: 'voiceai_legacy',
          linkedAt: activity.updatedAt,
          confidence: 1,
        },
      ],
      openLabels: [],
      sourceRefs: [`activity:${activity.id}`],
    },
  };
}

export function buildQuarantinedCalleeClaim(
  userId: string,
  activity: ActivityLedgerRecord,
  subjectId: EntityId,
  commitmentId: EntityId,
  temporal: BiTemporalWindow,
  activityUri: string
): MappedClaimProjection | null {
  if (!activity.outcome?.theySaid) return null;
  return {
    id: deriveMappedClaimId('act_callee', activity.id),
    userId,
    subjectId,
    objectEntityId: commitmentId,
    attribute: 'event_state',
    openPredicate: 'callee_reported_speech',
    value: clipText(activity.outcome.theySaid, 240),
    displayText: clipText(activity.outcome.theySaid, 240),
    scope: [`errand:${activity.id}`],
    temporal,
    epistemicState: 'quarantined',
    belief: makeBelief(0.5, 1, 'single_inferred'),
    provenance: makeProvenance({
      speaker: 'callee',
      sourceKind: 'live_tool',
      sessionId: activity.asked.sessionId,
      utteredAt: activity.updatedAt,
      quote: activity.outcome.theySaid,
      externalUri: activityUri,
      kind: 'claim',
    }),
    domain: 'work',
    sensitivity: 'ordinary',
    retractedByUser: false,
    forgottenAt: null,
    sourceRefs: [`activity:${activity.id}`],
  };
}

export function buildActivityMetadata(
  activity: ActivityLedgerRecord
): ActivityOntologyProjection['metadata'] {
  return {
    source: activity.source,
    revision: activity.revision,
    ...(activity.reason ? { reason: activity.reason } : {}),
    links: { ...activity.links },
    subjectName: activity.subject.name,
    ...(activity.subject.contactId ? { contactId: activity.subject.contactId } : {}),
    ...(activity.subject.relationship ? { relationship: activity.subject.relationship } : {}),
    askedSessionId: activity.asked.sessionId,
    askedAt: activity.asked.at,
    ...(activity.asked.words ? { askedWords: activity.asked.words } : {}),
    ...(activity.outcome ? { outcomeStatus: activity.outcome.status } : {}),
    ...(activity.outcome?.summary ? { outcomeSummary: activity.outcome.summary } : {}),
    ...(activity.outcome ? { outcomeActionItems: [...activity.outcome.actionItems] } : {}),
    createdAt: activity.createdAt,
    updatedAt: activity.updatedAt,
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
      id: projection.activityId,
      v: 1,
      kind: projection.kind,
      subject: {
        name: m.subjectName,
        ...(m.contactId ? { contactId: m.contactId } : {}),
        ...(m.relationship ? { relationship: m.relationship } : {}),
      },
      asked: {
        at: m.askedAt,
        sessionId: m.askedSessionId,
        ...(m.askedWords ? { words: m.askedWords } : {}),
      },
      state: projection.state,
      ...(m.reason ? { reason: m.reason } : {}),
      ...(scheduledFor ? { scheduledFor } : {}),
      ...(outcome ? { outcome } : {}),
      links: { ...m.links },
      source: m.source,
      revision: m.revision,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    },
  };
}
