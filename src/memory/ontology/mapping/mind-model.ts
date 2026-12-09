/**
 * Bidirectional mapper for `bogle_users/{uid}/mind_model/current` (`MindModel`) <->
 * canonical ontology claims (coping/feeling/support/care patterns, toldFerni, rejected
 * beliefs), semantic/causal edges, and avoided sensitivity topics.
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero-read/zero-write no-op).
 * Pure domain/mapping module: zero Firestore imports.
 *
 * @module memory/ontology/mapping/mind-model
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { resolveEntityKey } from '../domain/entity.js';
import { asEntityId } from '../domain/ids.js';
import type { OntologyEdge } from '../domain/relationship.js';
import type { OntologyTopic } from '../domain/topic.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import { buildEdge, buildTopic, deriveEdgeId, deriveTopicId } from '../use-cases/graph-builders.js';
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
  MindModelForwardResult,
  MindModelOntologyProjection,
  MindModelRecord,
  MindModelReverseResult,
  MindMomentRecord,
  MindPatternKind,
  MindPatternRecord,
  MindSensitivityRecord,
  MindToldRecord,
} from './types.js';

export type {
  MindModelForwardResult,
  MindModelOntologyProjection,
  MindModelRecord,
  MindModelReverseResult,
  MindMomentRecord,
  MindPatternKind,
  MindPatternRecord,
  MindSensitivityRecord,
  MindToldRecord,
};

const log = createLogger({ module: 'ontology-map-mind-model' });

function patternEpistemicState(pattern: MindPatternRecord) {
  if (pattern.contradictions > 0 && pattern.contradictions >= pattern.moments.length) {
    return 'contested' as const;
  }
  return pattern.moments.length >= 2 && pattern.contradictions === 0
    ? ('corroborated' as const)
    : ('hypothesized' as const);
}

/** Forward mapper: `mind_model/current` -> canonical ontology beliefs, edges & sensitivities. */
export function mindModelToOntology(
  userId: string,
  model: MindModelRecord,
  env: Env = process.env
): MindModelForwardResult {
  if (!ontologyMappersEnabled(env)) return { ok: false, reason: 'disabled' };
  if (!userId.trim() || model.userId !== userId) return { ok: false, reason: 'invalid' };

  const selfId = asEntityId('self');
  const patternClaims: MappedClaimProjection[] = [];
  const patternEdges: OntologyEdge[] = [];

  for (const p of model.patterns) {
    const claimId = deriveMappedClaimId('mm_pat', p.key);
    const state = patternEpistemicState(p);
    const belief = makeBelief(
      p.confidence,
      Math.max(1, p.moments.length),
      state === 'contested'
        ? 'contested'
        : state === 'corroborated'
          ? 'corroborated_inferred'
          : 'single_inferred'
    );
    const temporal = makeTemporalWindow({
      validFrom: p.moments[0]?.at ?? p.lastSeen,
      validTo: null,
      recordedAt: p.moments[0]?.at ?? p.lastSeen,
      lastConfirmedAt: p.lastSeen,
      temporalCertainty: 'inferred',
    });
    const provenance = makeProvenance({
      speaker: 'system_inference',
      sourceKind: 'consolidation',
      sessionId: p.moments[p.moments.length - 1]?.sessionId ?? null,
      utteredAt: p.lastSeen,
      externalUri: `uri:voiceai:mind_model:pattern:${p.key}`,
      kind: 'claim',
    });

    patternClaims.push({
      id: claimId, userId, subjectId: selfId, objectEntityId: null,
      attribute: 'coping_pattern', openPredicate: `mind_pattern:${p.kind}:${p.key}`,
      value: clipText(p.statement, 240), displayText: clipText(p.statement, 240),
      scope: [`mind_pattern:${p.kind}`], temporal, epistemicState: state, belief, provenance,
      domain: 'general', sensitivity: 'ordinary', retractedByUser: false, forgottenAt: null,
      sourceRefs: [`mind_model:pattern:${p.key}`],
      metadata: {
        key: p.key, kind: p.kind, contradictions: p.contradictions,
        momentsJson: JSON.stringify(p.moments),
      },
    });

    const targetKey = resolveEntityKey('habit_pattern', p.key) ?? `habit_pattern:${p.key}`;
    const targetId = deriveEntityId('habit_pattern', targetKey);
    const predicate = p.kind === 'support' || p.kind === 'coping' ? 'mitigates' : 'triggers';
    const edge = buildEdge(userId, deriveEdgeId(selfId, predicate, targetId, p.kind), {
      sourceId: selfId, targetId, predicate, qualifier: p.kind,
      views: ['semantic', 'causal', 'entity'], temporal,
      strength: Math.max(0.1, Math.min(1, p.confidence)), belief,
      valence: p.kind === 'support' || p.kind === 'care' ? 0.5 : -0.1,
      domain: 'general', supportingClaimIds: [claimId], provenance,
    }, null);
    if (edge) patternEdges.push(edge);
  }

  const toldClaims: MappedClaimProjection[] = model.toldFerni.map((item, idx) => ({
    id: deriveMappedClaimId('mm_told', `${idx}:${item.topic}`), userId, subjectId: selfId,
    objectEntityId: null, attribute: 'preference', openPredicate: 'told_ferni',
    value: clipText(item.topic, 240), displayText: clipText(item.topic, 240),
    scope: ['already_told'],
    temporal: makeTemporalWindow({ validFrom: item.at, validTo: null, recordedAt: item.at }),
    epistemicState: 'corroborated', belief: makeBelief(0.95, 2, 'direct_confirmed'),
    provenance: makeProvenance({
      speaker: 'caller', sourceKind: 'after_call_summary', utteredAt: item.at,
      externalUri: `uri:voiceai:mind_model:told:${idx}`, kind: 'evidence',
    }),
    domain: 'general', sensitivity: 'ordinary', retractedByUser: false, forgottenAt: null,
    sourceRefs: ['mind_model:told_ferni'],
  }));

  const rejectedClaims: MappedClaimProjection[] = (model.rejected ?? []).map((rej) => ({
    id: deriveMappedClaimId('mm_rej', rej.key), userId, subjectId: selfId, objectEntityId: null,
    attribute: 'coping_pattern', openPredicate: `mind_rejected:${rej.key}`,
    value: clipText(rej.statement, 240), displayText: clipText(rej.statement, 240),
    scope: ['retracted'],
    temporal: makeTemporalWindow({
      validFrom: model.updatedAt, validTo: model.updatedAt,
      recordedAt: model.updatedAt, supersededAt: model.updatedAt,
    }),
    epistemicState: 'retracted', belief: makeBelief(0, 1, 'direct_confirmed'),
    provenance: makeProvenance({
      speaker: 'caller', sourceKind: 'app_correction', utteredAt: model.updatedAt,
      externalUri: `uri:voiceai:mind_model:rejected:${rej.key}`, kind: 'evidence',
    }),
    domain: 'general', sensitivity: 'ordinary', retractedByUser: true, forgottenAt: null,
    sourceRefs: [`mind_model:rejected:${rej.key}`], metadata: { key: rej.key },
  }));

  const sensitivityTopics: OntologyTopic[] = [];
  for (const s of model.sensitivities) {
    const slugSeed = s.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sensitivity';
    const topic = buildTopic(userId, deriveTopicId('general', slugSeed), {
      slug: s.topic, label: clipText(s.topic, 120), domain: 'general', sensitivity: 'let_them_lead',
      callerAvoidance: { avoided: true, how: clipText(s.how, 160), setAt: s.at },
    }, null, s.at);
    if (topic) sensitivityTopics.push(topic);
  }

  const currentStateClaim: MappedClaimProjection | null = model.current
    ? {
        id: deriveMappedClaimId('mm_cur', model.current.at), userId, subjectId: selfId,
        objectEntityId: null, attribute: 'event_state', openPredicate: 'mind_current_state',
        value: clipText(model.current.state, 240), displayText: clipText(model.current.state, 240),
        scope: ['transient_state'],
        temporal: makeTemporalWindow({
          validFrom: model.current.at, validTo: model.current.until, recordedAt: model.current.at,
        }),
        epistemicState: 'asserted', belief: makeBelief(0.85, 1, 'direct_single'),
        provenance: makeProvenance({
          speaker: 'caller', sourceKind: 'after_call_summary', utteredAt: model.current.at,
          externalUri: 'uri:voiceai:mind_model:current', kind: 'claim',
        }),
        domain: 'general', sensitivity: 'ordinary', retractedByUser: false, forgottenAt: null,
        sourceRefs: ['mind_model:current'],
      }
    : null;

  log.debug(
    { uid: userId, patterns: patternClaims.length, sensitivities: sensitivityTopics.length, told: toldClaims.length },
    'Mapped mind_model to ontology'
  );
  return {
    ok: true,
    projection: {
      userId, calls: model.calls, updatedAt: model.updatedAt,
      patternClaims, toldClaims, rejectedClaims, patternEdges, sensitivityTopics,
      currentStateClaim, rejectedSensitivities: [...(model.rejectedSensitivities ?? [])],
    },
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
    topic: c.value, at: c.temporal.recordedAt,
  }));
  const sensitivities: MindSensitivityRecord[] = projection.sensitivityTopics.map((t) => ({
    topic: t.label, how: t.callerAvoidance.how ?? 'gentle',
    at: t.callerAvoidance.setAt ?? t.salience.lastMentionedAt,
  }));
  const rejected = projection.rejectedClaims.map((c) => ({
    key: String(c.metadata?.key ?? c.id), statement: c.value,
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
      userId: projection.userId, version: 1, calls: projection.calls, toldFerni, patterns,
      ...(current ? { current } : {}), sensitivities,
      ...(rejected.length > 0 ? { rejected } : {}),
      ...(projection.rejectedSensitivities.length > 0
        ? { rejectedSensitivities: [...projection.rejectedSensitivities] }
        : {}),
      updatedAt: projection.updatedAt,
    },
  };
}
