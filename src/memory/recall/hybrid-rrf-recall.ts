/**
 * Hybrid BM25 + Dense + 1-Hop Bi-Temporal Ontology Graph RRF retriever.
 * @module memory/recall/hybrid-rrf-recall
 */
import { STOPWORDS } from '../domain/forgotten.js';
import type { OntologyHyperedge } from '../ontology/domain/hyperedge.js';
import type { EntityId } from '../ontology/domain/primitives.js';
import type { OntologyEdge } from '../ontology/domain/relationship.js';
import { asksAboutPast, isClosed } from './fact-validity-recall.js';
import {
  buildOntologyIndex,
  collectOntologyDrafts,
  finitePos,
  mentionsPhrase,
  type CandidateDraft,
  type OntologyIndex,
  type OntologyRecallSnapshot,
} from './ontology-graph-recall.js';
import { estimateTokens, withinTokens, type SemanticIndex } from './semantic-recall.js';
import type { RecallBlend, RecallFact, RecallSnapshot } from './session-recall.js';

export type { OntologyRecallSnapshot };
export const RECALL_TOKENS_PER_TURN = 180;
const [BM25_K1, BM25_B, RRF_K, W_BM25, W_DENSE, W_GRAPH, HIST_FACTOR, RECENCY_DAYS] = [
  1.2, 0.75, 60, 1.0, 1.2, 1.1, 0.85, 30,
];
const SELF_ENTITY = /^(speaker|user|me)$/i;
export interface HybridRecallOptions {
  readonly surfaced?: ReadonlySet<string>;
  readonly max?: number;
  readonly perEntity?: number;
  readonly usedThisTurn?: ReadonlyMap<string, number>;
  readonly blend?: RecallBlend;
  readonly semanticIndex?: Pick<SemanticIndex, 'matches'>;
  readonly queryEmbedding?: readonly number[];
  readonly tokenBudget?: number;
  readonly now?: number;
}
type HybridScoredItem = Omit<CandidateDraft, 'historical' | 'confidence' | 'extractedAt'> & {
  readonly bm25Score: number;
  readonly rrfScore: number;
};
export interface HybridRecallResult {
  readonly facts: RecallFact[];
  readonly edges: OntologyEdge[];
  readonly hyperedges: OntologyHyperedge[];
  readonly followUps: string[];
  readonly items: HybridScoredItem[];
  readonly tokensUsed: number;
}

function tokenize(text: string): string[] {
  const raw =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{N}']+/gu) ?? [];
  return raw
    .map((t) => t.replace(/'s$/u, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
    .map((t) => (t.length > 3 && /[^s]s$/u.test(t) ? t.slice(0, -1) : t));
}

function computeBm25Map(query: string, docs: readonly CandidateDraft[]): Map<string, number> {
  const qTerms = [...new Set(tokenize(query))];
  const scores = new Map<string, number>();
  if (qTerms.length === 0 || docs.length === 0) return scores;
  const docTerms = docs.map((d) => tokenize(d.text));
  const avgdl = docTerms.reduce((sum, t) => sum + t.length, 0) / docs.length;
  if (!Number.isFinite(avgdl) || avgdl <= 0) return scores;
  const df = new Map<string, number>();
  for (const terms of docTerms) for (const t of new Set(terms)) df.set(t, (df.get(t) ?? 0) + 1);
  docs.forEach((doc, i) => {
    const terms = docTerms[i] ?? [];
    const tf = new Map<string, number>();
    for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    const norm = 1 - BM25_B + BM25_B * (terms.length / avgdl);
    let score = 0;
    for (const q of qTerms) {
      const freq = tf.get(q) ?? 0;
      if (freq === 0) continue;
      const d = df.get(q) ?? 0;
      score +=
        Math.log(1 + (docs.length - d + 0.5) / (d + 0.5)) *
        ((freq * (BM25_K1 + 1)) / (freq + BM25_K1 * norm));
    }
    if (Number.isFinite(score) && score > 0) scores.set(doc.id, score);
  });
  return scores;
}

const rankMap = (items: Array<{ id: string; score: number }>): Map<string, number> => {
  const valid = items.filter((e) => Number.isFinite(e.score) && e.score > 0);
  valid.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return new Map(valid.map((e, i) => [e.id, i + 1]));
};

const recencyDecay = (iso: string | undefined, now: number): number => {
  const t = iso && Number.isFinite(now) ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.exp(-Math.max(0, now - t) / 86_400_000 / RECENCY_DAYS) : 0;
};

function fuseRrfCandidates(
  drafts: readonly CandidateDraft[],
  userText: string,
  now: number,
  namedOnly: boolean
): HybridScoredItem[] {
  const bm25 = computeBm25Map(userText, drafts);
  const rBm25 = rankMap([...bm25].map(([id, score]) => ({ id, score })));
  const rDense = rankMap(drafts.map((d) => ({ id: d.id, score: finitePos(d.denseScore) })));
  const rGraph = rankMap(drafts.map((d) => ({ id: d.id, score: finitePos(d.graphScore) })));
  const scored: Array<HybridScoredItem & { tie: number }> = [];
  for (const d of drafts) {
    const [bm25Score, denseScore, graphScore] = [
      finitePos(bm25.get(d.id)),
      finitePos(d.denseScore),
      finitePos(d.graphScore),
    ];
    if ((namedOnly && graphScore === 0) || bm25Score + denseScore + graphScore === 0) continue;
    const [b, dn, g] = [rBm25.get(d.id), rDense.get(d.id), rGraph.get(d.id)];
    const raw =
      (b !== undefined ? W_BM25 / (RRF_K + b) : 0) +
      (dn !== undefined ? W_DENSE / (RRF_K + dn) : 0) +
      (g !== undefined ? W_GRAPH / (RRF_K + g) : 0);
    const { historical: hist, confidence, extractedAt, ...base } = d;
    scored.push({
      ...base,
      denseScore,
      graphScore,
      bm25Score,
      rrfScore: hist ? raw * HIST_FACTOR : raw,
      tie: 0.6 * finitePos(confidence) + 0.4 * recencyDecay(extractedAt, now),
    });
  }
  scored.sort((a, b) =>
    Math.abs(b.rrfScore - a.rrfScore) > 1e-9
      ? b.rrfScore - a.rrfScore
      : b.tie - a.tie || a.id.localeCompare(b.id)
  );
  return scored.map(({ tie: _tie, ...clean }) => clean);
}

/** Pure Hybrid BM25 + Dense + 1-Hop Bi-Temporal Ontology Graph RRF retriever (flat 180-token budget). */
export function hybridRrfRecall(
  snapshot: RecallSnapshot,
  userText: string,
  opts: HybridRecallOptions = {}
): HybridRecallResult {
  const now = opts.now ?? opts.blend?.now ?? Date.now();
  if (!Number.isFinite(now)) {
    return { facts: [], edges: [], hyperedges: [], followUps: [], items: [], tokensUsed: 0 };
  }
  const [surfaced, max, perEntity] = [
    opts.surfaced ?? new Set<string>(),
    finitePos(opts.max) || 8,
    finitePos(opts.perEntity) || 2,
  ];
  const budget =
    opts.tokenBudget !== undefined ? finitePos(opts.tokenBudget) : RECALL_TOKENS_PER_TURN;
  const usedThisTurn = opts.usedThisTurn ?? new Map<string, number>();
  const includePast = asksAboutPast(userText);
  const dense = opts.blend?.semantic ?? opts.semanticIndex?.matches();
  const ont = snapshot.ontologySnapshot;
  const idx: OntologyIndex | undefined = ont ? buildOntologyIndex(ont, userText) : undefined;
  const { drafts, oneHop } =
    ont && idx
      ? collectOntologyDrafts(ont, idx, {
          now,
          includePast,
          surfaced,
          dense,
          qVec: opts.queryEmbedding,
        })
      : { drafts: [] as CandidateDraft[], oneHop: new Set<EntityId>() };

  for (const fact of snapshot.facts) {
    const id = `${fact.entity}|${fact.key}|${fact.value}`.toLowerCase();
    if (surfaced.has(id) || (isClosed(fact, now) && !includePast)) continue;
    const named = !SELF_ENTITY.test(fact.entity) && mentionsPhrase(userText, fact.entity);
    const linked = idx?.canonicalByPhrase.get(fact.entity.trim().toLowerCase());
    const directHit = named || (linked !== undefined && idx?.seedIds.has(linked) === true);
    drafts.push({
      id,
      kind: 'fact',
      entityKey: fact.entity.toLowerCase(),
      text: `${fact.entity} ${fact.key.replace(/_/g, ' ')} ${fact.value}`,
      fact,
      denseScore: finitePos(dense?.get(id)),
      graphScore: directHit ? 1.0 : linked !== undefined && oneHop.has(linked) ? 0.7 : 0,
      historical: Boolean(fact.supersededAt) || isClosed(fact, now),
      confidence: finitePos(fact.confidence),
      extractedAt: fact.extractedAt,
    });
  }

  const ranked = fuseRrfCandidates(drafts, userText, now, opts.blend?.namedOnly === true);
  const counts = new Map<string, number>();
  const diverse = ranked
    .filter((item) => {
      const n = counts.get(item.entityKey) ?? usedThisTurn.get(item.entityKey) ?? 0;
      if (n >= perEntity || counts.size > max * perEntity) return false;
      counts.set(item.entityKey, n + 1);
      return true;
    })
    .slice(0, max);
  const budgeted = withinTokens(diverse, (i) => i.text, budget);
  const used = estimateTokens(budgeted.map((i) => i.text));
  const followUps = withinTokens(snapshot.followUps, (f) => f, Math.max(0, budget - used));
  return {
    facts: budgeted.map((i) => i.fact),
    edges: budgeted.flatMap((i) => (i.edge ? [i.edge] : [])),
    hyperedges: budgeted.flatMap((i) => (i.hyperedge ? [i.hyperedge] : [])),
    followUps,
    items: budgeted,
    tokensUsed: used + estimateTokens(followUps),
  };
}
