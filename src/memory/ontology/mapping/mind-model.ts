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
import { asEntityId, type EntityId } from '../domain/ids.js';
import type { OntologyEdge } from '../domain/relationship.js';
import { deriveEntityId } from '../use-cases/entity-writer.js';
import { buildEdge, deriveEdgeId } from '../use-cases/graph-builders.js';
import {
  mapMindCurrentStateClaim,
  mapMindSensitivityTopics,
  ontologyToMindModel,
} from './mind-model-reverse.js';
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

export { ontologyToMindModel };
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

function mapMindPatterns(
  userId: string,
  selfId: EntityId,
  patterns: readonly MindPatternRecord[]
): {
  readonly patternClaims: MappedClaimProjection[];
  readonly patternEdges: OntologyEdge[];
} {
  const patternClaims: MappedClaimProjection[] = [];
  const patternEdges: OntologyEdge[] = [];

  for (const p of patterns) {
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
      id: claimId,
      userId,
      subjectId: selfId,
      objectEntityId: null,
      attribute: 'coping_pattern',
      openPredicate: `mind_pattern:${p.kind}:${p.key}`,
      value: clipText(p.statement, 240),
      displayText: clipText(p.statement, 240),
      scope: [`mind_pattern:${p.kind}`],
      temporal,
      epistemicState: state,
      belief,
      provenance,
      domain: 'general',
      sensitivity: 'ordinary',
      retractedByUser: false,
      forgottenAt: null,
      sourceRefs: [`mind_model:pattern:${p.key}`],
      metadata: {
        key: p.key,
        kind: p.kind,
        contradictions: p.contradictions,
        momentsJson: JSON.stringify(p.moments),
      },
    });

    const targetKey = resolveEntityKey('habit_pattern', p.key) ?? `habit_pattern:${p.key}`;
    const targetId = deriveEntityId('habit_pattern', targetKey);
    const predicate = p.kind === 'support' || p.kind === 'coping' ? 'mitigates' : 'triggers';
    const edge = buildEdge(
      userId,
      deriveEdgeId(selfId, predicate, targetId, p.kind),
      {
        sourceId: selfId,
        targetId,
        predicate,
        qualifier: p.kind,
        views: ['semantic', 'causal', 'entity'],
        temporal,
        strength: Math.max(0.1, Math.min(1, p.confidence)),
        belief,
        valence: p.kind === 'support' || p.kind === 'care' ? 0.5 : -0.1,
        domain: 'general',
        supportingClaimIds: [claimId],
        provenance,
      },
      null
    );
    if (edge) patternEdges.push(edge);
  }
  return { patternClaims, patternEdges };
}

function mapMindToldAndRejected(userId: string, selfId: EntityId, model: MindModelRecord) {
  const toldClaims: MappedClaimProjection[] = model.toldFerni.map((item, idx) => ({
    id: deriveMappedClaimId('mm_told', `${idx}:${item.topic}`),
    userId,
    subjectId: selfId,
    objectEntityId: null,
    attribute: 'preference',
    openPredicate: 'told_ferni',
    value: clipText(item.topic, 240),
    displayText: clipText(item.topic, 240),
    scope: ['already_told'],
    temporal: makeTemporalWindow({ validFrom: item.at, validTo: null, recordedAt: item.at }),
    epistemicState: 'corroborated',
    belief: makeBelief(0.95, 2, 'direct_confirmed'),
    provenance: makeProvenance({
      speaker: 'caller',
      sourceKind: 'after_call_summary',
      utteredAt: item.at,
      externalUri: `uri:voiceai:mind_model:told:${idx}`,
      kind: 'evidence',
    }),
    domain: 'general',
    sensitivity: 'ordinary',
    retractedByUser: false,
    forgottenAt: null,
    sourceRefs: ['mind_model:told_ferni'],
  }));

  const rejectedClaims: MappedClaimProjection[] = (model.rejected ?? []).map((rej) => ({
    id: deriveMappedClaimId('mm_rej', rej.key),
    userId,
    subjectId: selfId,
    objectEntityId: null,
    attribute: 'coping_pattern',
    openPredicate: `mind_rejected:${rej.key}`,
    value: clipText(rej.statement, 240),
    displayText: clipText(rej.statement, 240),
    scope: ['retracted'],
    temporal: makeTemporalWindow({
      validFrom: model.updatedAt,
      validTo: model.updatedAt,
      recordedAt: model.updatedAt,
      supersededAt: model.updatedAt,
    }),
    epistemicState: 'retracted',
    belief: makeBelief(0, 1, 'direct_confirmed'),
    provenance: makeProvenance({
      speaker: 'caller',
      sourceKind: 'app_correction',
      utteredAt: model.updatedAt,
      externalUri: `uri:voiceai:mind_model:rejected:${rej.key}`,
      kind: 'evidence',
    }),
    domain: 'general',
    sensitivity: 'ordinary',
    retractedByUser: true,
    forgottenAt: null,
    sourceRefs: [`mind_model:rejected:${rej.key}`],
    metadata: { key: rej.key },
  }));

  return { toldClaims, rejectedClaims };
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
  const { patternClaims, patternEdges } = mapMindPatterns(userId, selfId, model.patterns);
  const { toldClaims, rejectedClaims } = mapMindToldAndRejected(userId, selfId, model);
  const sensitivityTopics = mapMindSensitivityTopics(userId, model.sensitivities);
  const currentStateClaim = mapMindCurrentStateClaim(userId, selfId, model.current);

  log.debug(
    {
      uid: userId,
      patterns: patternClaims.length,
      sensitivities: sensitivityTopics.length,
      told: toldClaims.length,
    },
    'Mapped mind_model to ontology'
  );
  return {
    ok: true,
    projection: {
      userId,
      calls: model.calls,
      updatedAt: model.updatedAt,
      patternClaims,
      toldClaims,
      rejectedClaims,
      patternEdges,
      sensitivityTopics,
      currentStateClaim,
      rejectedSensitivities: [...(model.rejectedSensitivities ?? [])],
    },
  };
}
