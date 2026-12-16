/**
 * Wire 2 producer: synthesize bounded causal chains, BDI value-action drift,
 * and sensitivity-aware curiosity candidates from `OntologyRecallSnapshot`
 * with W1 persona domain visibility filtering.
 *
 * Pure use-case module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/use-cases/turn-signals
 */

import type { OntologyRecallSnapshot } from '../../recall/ontology-graph-recall.js';
import { personaCanSeeDomain } from '../domain/canonical-domains.js';

export interface ComputedOntologyTurnSignals {
  readonly causalChains: ReadonlyArray<{
    readonly id: string;
    readonly cause: string;
    readonly effect: string;
    readonly hops: number;
    readonly confidence: number;
  }>;
  readonly bdiDrifts: ReadonlyArray<{
    readonly id: string;
    readonly statedValue: string;
    readonly observedPattern: string;
    readonly driftScore: number;
  }>;
  readonly curiosityCandidates: ReadonlyArray<{
    readonly id: string;
    readonly question: string;
    readonly priority: number;
    readonly sensitivity?: 'normal' | 'delicate' | 'let_them_lead';
  }>;
}

const CAUSAL_SET = new Set(['causes', 'aggravates', 'mitigates', 'triggers', 'blocks']);

export function computeOntologyTurnSignals(
  snapshot: OntologyRecallSnapshot | undefined,
  queryText: string,
  personaId = 'ferni'
): ComputedOntologyTurnSignals {
  if (!snapshot || snapshot.edges.length === 0) {
    return { causalChains: [], bdiDrifts: [], curiosityCandidates: [] };
  }

  const byId = new Map(snapshot.entities.map((e) => [e.id, e]));
  const queryLower = queryText.toLowerCase();
  const matchesTurn = (name: string): boolean =>
    name
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3)
      .some((t) => queryLower.includes(t));

  const causalChains: Array<{
    id: string;
    cause: string;
    effect: string;
    hops: number;
    confidence: number;
  }> = [];
  const bdiDrifts: Array<{
    id: string;
    statedValue: string;
    observedPattern: string;
    driftScore: number;
  }> = [];
  const curiosityCandidates: Array<{
    id: string;
    question: string;
    priority: number;
    sensitivity?: 'normal' | 'delicate' | 'let_them_lead';
  }> = [];

  for (const edge of snapshot.edges) {
    if (edge.forgottenAt !== null || edge.temporal.supersededAt !== null) continue;
    if (!personaCanSeeDomain(personaId, edge.domain)) continue;
    const src = byId.get(edge.sourceId);
    const dst = byId.get(edge.targetId);
    if (!src || !dst) continue;
    if (!matchesTurn(src.canonicalName) && !matchesTurn(dst.canonicalName)) continue;

    if (CAUSAL_SET.has(edge.predicate)) {
      causalChains.push({
        id: edge.id,
        cause: src.canonicalName,
        effect: `${edge.predicate.replace(/_/g, ' ')} ${dst.canonicalName}`,
        hops: 1,
        confidence: edge.belief.mean,
      });
    }

    if (
      (edge.predicate === 'conflicts_with' || edge.predicate === 'blocks') &&
      (src.type === 'value' || src.type === 'goal' || dst.type === 'value' || dst.type === 'goal')
    ) {
      const valueEntity = src.type === 'value' || src.type === 'goal' ? src : dst;
      const patternEntity = valueEntity === src ? dst : src;
      bdiDrifts.push({
        id: edge.id,
        statedValue: valueEntity.canonicalName,
        observedPattern: patternEntity.canonicalName,
        driftScore: Math.max(edge.strength, edge.belief.mean),
      });
    }

    if (edge.belief.variance >= 0.15 && edge.belief.mean < 0.7) {
      const sensitivity =
        edge.sensitivity === 'let_them_lead' ||
        edge.sensitivity === 'private_sensitive' ||
        edge.sensitivity === 'crisis_locked'
          ? 'let_them_lead'
          : 'normal';
      curiosityCandidates.push({
        id: edge.id,
        question: `How is ${dst.canonicalName} going lately?`,
        priority: Number((edge.belief.variance * 2).toFixed(2)),
        sensitivity,
      });
    }
  }

  return {
    causalChains: causalChains.slice(0, 3),
    bdiDrifts: bdiDrifts.slice(0, 2),
    curiosityCandidates: curiosityCandidates.slice(0, 2),
  };
}
