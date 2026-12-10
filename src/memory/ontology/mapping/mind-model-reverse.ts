/**
 * Reverse mapper and auxiliary claim/topic builders for `mind_model` <-> ontology.
 *
 * @module memory/ontology/mapping/mind-model-reverse
 */

import type { Env } from '../../../config/env-flag.js';
import type { EntityId } from '../domain/ids.js';
import type { OntologyTopic } from '../domain/topic.js';
import { buildTopic, deriveTopicId } from '../use-cases/graph-builders.js';
import {
  clipText,
  deriveMappedClaimId,
  makeBelief,
  makeProvenance,
  makeTemporalWindow,
  ontologyMappersEnabled,
  type MappedClaimProjection,
} from './shared.js';
import type {
  MindModelOntologyProjection,
  MindModelRecord,
  MindModelReverseResult,
  MindMomentRecord,
  MindPatternKind,
  MindPatternRecord,
  MindSensitivityRecord,
  MindToldRecord,
} from './types.js';

export function mapMindSensitivityTopics(
  userId: string,
  sensitivities: readonly MindSensitivityRecord[]
): OntologyTopic[] {
  const topics: OntologyTopic[] = [];
  for (const s of sensitivities) {
    const slugSeed = s.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sensitivity';
    const topic = buildTopic(
      userId,
      deriveTopicId('general', slugSeed),
      {
        slug: s.topic,
        label: clipText(s.topic, 120),
        domain: 'general',
        sensitivity: 'let_them_lead',
        callerAvoidance: { avoided: true, how: clipText(s.how, 160), setAt: s.at },
      },
      null,
      s.at
    );
    if (topic) topics.push(topic);
  }
  return topics;
}

export function mapMindCurrentStateClaim(
  userId: string,
  selfId: EntityId,
  current: MindModelRecord['current']
): MappedClaimProjection | null {
  if (!current) return null;
  return {
    id: deriveMappedClaimId('mm_cur', current.at),
    userId,
    subjectId: selfId,
    objectEntityId: null,
    attribute: 'event_state',
    openPredicate: 'mind_current_state',
    value: clipText(current.state, 240),
    displayText: clipText(current.state, 240),
    scope: ['transient_state'],
    temporal: makeTemporalWindow({
      validFrom: current.at,
      validTo: current.until,
      recordedAt: current.at,
    }),
    epistemicState: 'asserted',
    belief: makeBelief(0.85, 1, 'direct_single'),
    provenance: makeProvenance({
      speaker: 'caller',
      sourceKind: 'after_call_summary',
      utteredAt: current.at,
      externalUri: 'uri:voiceai:mind_model:current',
      kind: 'claim',
    }),
    domain: 'general',
    sensitivity: 'ordinary',
    retractedByUser: false,
    forgottenAt: null,
    sourceRefs: ['mind_model:current'],
  };
}

/** Reverse mapper: ontology projection -> lossless `MindModelRecord`. */
export function ontologyToMindModel(
  projection: MindModelOntologyProjection,
  env: Env = process.env
): MindModelReverseResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };

  const patterns: MindPatternRecord[] = projection.patternClaims.map((claim) => {
    const meta = claim.metadata ?? {};
    let moments: MindMomentRecord[] = [];
    if (typeof meta.momentsJson === 'string') {
      try {
        const parsed = JSON.parse(meta.momentsJson) as unknown;
        if (Array.isArray(parsed)) moments = parsed as MindMomentRecord[];
      } catch {
        moments = [];
      }
    }
    return {
      key: String(meta.key ?? claim.id),
      kind: (meta.kind as MindPatternKind) ?? 'coping',
      statement: claim.value,
      moments,
      contradictions: Number(meta.contradictions ?? 0),
      confidence: claim.belief.mean,
      lastSeen: claim.temporal.lastConfirmedAt,
    };
  });

  const toldFerni: MindToldRecord[] = projection.toldClaims.map((c) => ({
    topic: c.value,
    at: c.temporal.recordedAt,
  }));
  const sensitivities: MindSensitivityRecord[] = projection.sensitivityTopics.map((t) => ({
    topic: t.label,
    how: t.callerAvoidance.how ?? 'gentle',
    at: t.callerAvoidance.setAt ?? t.salience.lastMentionedAt,
  }));
  const rejected = projection.rejectedClaims.map((c) => ({
    key: String(c.metadata?.key ?? c.id),
    statement: c.value,
  }));
  const current =
    projection.currentStateClaim && projection.currentStateClaim.temporal.validTo
      ? {
          state: projection.currentStateClaim.value,
          at: projection.currentStateClaim.temporal.validFrom ?? projection.updatedAt,
          until: projection.currentStateClaim.temporal.validTo,
        }
      : undefined;

  return {
    ok: true,
    model: {
      userId: projection.userId,
      version: 1,
      calls: projection.calls,
      toldFerni,
      patterns,
      ...(current ? { current } : {}),
      sensitivities,
      ...(rejected.length > 0 ? { rejected } : {}),
      ...(projection.rejectedSensitivities.length > 0
        ? { rejectedSensitivities: [...projection.rejectedSensitivities] }
        : {}),
      updatedAt: projection.updatedAt,
    },
  };
}
