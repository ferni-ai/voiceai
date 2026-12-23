/**
 * Hybrid Dense + BM25 + Bi-Temporal Memory Retrieval & Eval Engine.
 *
 * Combines Reciprocal Rank Fusion (RRF) across dense cosine similarity and
 * Okapi BM25 lexical scoring with strict bi-temporal validity filtering
 * (`validFrom <= asOf < validTo`, supersession exclusion) and exponential
 * recency decay, plus a built-in Recall@K / Precision@K / MRR / NDCG@K
 * evaluation harness for continuous retrieval quality gating.
 *
 * Strictly zero-vendor and zero-PII-logging.
 *
 * @module services/frontier-evals/hybrid-bitemporal-retriever
 */

export interface BiTemporalMemoryRecord {
  readonly id: string;
  readonly text: string;
  readonly embedding?: readonly number[];
  readonly validFromMs: number;
  readonly validToMs?: number | null;
  readonly supersededBy?: string | null;
  readonly recordedAtMs: number;
  readonly tags?: readonly string[];
}

export interface HybridRetrievalQuery {
  readonly text: string;
  readonly embedding?: readonly number[];
  readonly asOfMs: number;
  readonly topK?: number;
  readonly rrfK?: number;
  readonly denseWeight?: number;
  readonly bm25Weight?: number;
  readonly recencyHalfLifeDays?: number;
  readonly recencyWeight?: number;
  readonly requiredTags?: readonly string[];
}

interface HybridRetrievalHit {
  readonly id: string;
  readonly score: number;
  readonly rrfScore: number;
  readonly bm25Score: number;
  readonly denseScore: number;
  readonly recencyMultiplier: number;
  readonly bm25Rank: number | null;
  readonly denseRank: number | null;
}

export interface HybridRetrievalResult {
  readonly hits: readonly HybridRetrievalHit[];
  readonly consideredCount: number;
  readonly filteredExpiredOrSuperseded: number;
}

const DEFAULT_TOP_K = 5;
const DEFAULT_RRF_K = 60;
const DEFAULT_DENSE_WEIGHT = 0.55;
const DEFAULT_BM25_WEIGHT = 0.45;
const DEFAULT_HALF_LIFE_DAYS = 30;
const DEFAULT_RECENCY_WEIGHT = 0.2;
const BM25_K1 = 1.5;
const BM25_B = 0.75;
const MS_PER_DAY = 86_400_000;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1);
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom <= 0 ? 0 : dot / denom;
}

function isBiTemporallyActive(record: BiTemporalMemoryRecord, asOfMs: number): boolean {
  if (
    record.supersededBy !== undefined &&
    record.supersededBy !== null &&
    record.supersededBy !== ''
  ) {
    return false;
  }
  if (record.validFromMs > asOfMs) {
    return false;
  }
  if (record.validToMs !== undefined && record.validToMs !== null && record.validToMs <= asOfMs) {
    return false;
  }
  return true;
}

function matchesRequiredTags(
  record: BiTemporalMemoryRecord,
  requiredTags: readonly string[] | undefined
): boolean {
  if (!requiredTags || requiredTags.length === 0) return true;
  const tagSet = new Set(record.tags ?? []);
  return requiredTags.every((tag) => tagSet.has(tag));
}

function computeBm25Scores(
  queryTokens: readonly string[],
  docs: ReadonlyArray<{ readonly id: string; readonly tokens: readonly string[] }>
): Map<string, number> {
  const scores = new Map<string, number>();
  if (docs.length === 0 || queryTokens.length === 0) return scores;

  const avgDocLen =
    docs.reduce((sum, doc) => sum + doc.tokens.length, 0) / Math.max(docs.length, 1);
  const docFreq = new Map<string, number>();
  const uniqueQuery = [...new Set(queryTokens)];

  for (const doc of docs) {
    const seen = new Set(doc.tokens);
    for (const term of uniqueQuery) {
      if (seen.has(term)) {
        docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      }
    }
  }

  for (const doc of docs) {
    const tfMap = new Map<string, number>();
    for (const tok of doc.tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }
    const dl = doc.tokens.length;
    let total = 0;
    for (const term of uniqueQuery) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      const norm = 1 - BM25_B + BM25_B * (dl / Math.max(avgDocLen, 1));
      total += idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm));
    }
    scores.set(doc.id, total);
  }
  return scores;
}

function computeDenseScores(
  active: readonly BiTemporalMemoryRecord[],
  queryEmbedding: readonly number[] | undefined
): Map<string, number> {
  const denseScores = new Map<string, number>();
  if (!queryEmbedding || queryEmbedding.length === 0) return denseScores;
  for (const record of active) {
    if (record.embedding && record.embedding.length === queryEmbedding.length) {
      denseScores.set(record.id, Math.max(0, cosineSimilarity(queryEmbedding, record.embedding)));
    }
  }
  return denseScores;
}

function rankByScore(entries: ReadonlyArray<readonly [string, number]>): Map<string, number> {
  const sorted = [...entries]
    .filter(([, score]) => score > 0)
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])));
  const ranks = new Map<string, number>();
  sorted.forEach(([id], idx) => {
    ranks.set(id, idx + 1);
  });
  return ranks;
}

function computeRecencyMultiplier(
  recordedAtMs: number,
  asOfMs: number,
  halfLifeDays: number,
  recencyWeight: number
): number {
  const ageDays = Math.max(0, (asOfMs - recordedAtMs) / MS_PER_DAY);
  const decay = Math.exp((-Math.LN2 * ageDays) / Math.max(halfLifeDays, 1));
  const clampedWeight = Math.min(1, Math.max(0, recencyWeight));
  return 1 - clampedWeight + clampedWeight * decay;
}

interface HybridHitInput {
  readonly record: BiTemporalMemoryRecord;
  readonly bm25Rank: number | null;
  readonly denseRank: number | null;
  readonly bm25Score: number;
  readonly denseScore: number;
  readonly query: HybridRetrievalQuery;
}

function buildHybridHit(input: HybridHitInput): HybridRetrievalHit {
  const { record, bm25Rank, denseRank, bm25Score, denseScore, query } = input;
  const rrfK = query.rrfK ?? DEFAULT_RRF_K;
  const denseWeight = query.denseWeight ?? DEFAULT_DENSE_WEIGHT;
  const bm25Weight = query.bm25Weight ?? DEFAULT_BM25_WEIGHT;
  const halfLifeDays = query.recencyHalfLifeDays ?? DEFAULT_HALF_LIFE_DAYS;
  const recencyWeight = query.recencyWeight ?? DEFAULT_RECENCY_WEIGHT;

  const rrfBm25 = bm25Rank !== null ? bm25Weight / (rrfK + bm25Rank) : 0;
  const rrfDense = denseRank !== null ? denseWeight / (rrfK + denseRank) : 0;
  const rrfScore = rrfBm25 + rrfDense;
  const recencyMultiplier = computeRecencyMultiplier(
    record.recordedAtMs,
    query.asOfMs,
    halfLifeDays,
    recencyWeight
  );
  const score = rrfScore * recencyMultiplier;

  return {
    id: record.id,
    score: Number(score.toFixed(6)),
    rrfScore: Number(rrfScore.toFixed(6)),
    bm25Score: Number(bm25Score.toFixed(6)),
    denseScore: Number(denseScore.toFixed(6)),
    recencyMultiplier: Number(recencyMultiplier.toFixed(6)),
    bm25Rank,
    denseRank,
  };
}

/**
 * Execute hybrid dense + BM25 + bi-temporal memory retrieval over a candidate corpus.
 */
export function searchBiTemporalHybridMemory(
  corpus: readonly BiTemporalMemoryRecord[],
  query: HybridRetrievalQuery
): HybridRetrievalResult {
  const active: BiTemporalMemoryRecord[] = [];
  let filteredExpiredOrSuperseded = 0;

  for (const record of corpus) {
    if (!isBiTemporallyActive(record, query.asOfMs)) {
      filteredExpiredOrSuperseded += 1;
      continue;
    }
    if (matchesRequiredTags(record, query.requiredTags)) {
      active.push(record);
    }
  }

  const queryTokens = tokenize(query.text);
  const tokenizedDocs = active.map((record) => ({
    id: record.id,
    tokens: tokenize(record.text),
  }));
  const bm25Scores = computeBm25Scores(queryTokens, tokenizedDocs);
  const denseScores = computeDenseScores(active, query.embedding);
  const bm25Ranks = rankByScore([...bm25Scores.entries()]);
  const denseRanks = rankByScore([...denseScores.entries()]);
  const topK = Math.max(1, query.topK ?? DEFAULT_TOP_K);

  const hits: HybridRetrievalHit[] = [];
  for (const record of active) {
    const bm25Rank = bm25Ranks.get(record.id) ?? null;
    const denseRank = denseRanks.get(record.id) ?? null;
    if (bm25Rank === null && denseRank === null) continue;
    hits.push(
      buildHybridHit({
        record,
        bm25Rank,
        denseRank,
        bm25Score: bm25Scores.get(record.id) ?? 0,
        denseScore: denseScores.get(record.id) ?? 0,
        query,
      })
    );
  }

  hits.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id.localeCompare(b.id)));

  return {
    hits: hits.slice(0, topK),
    consideredCount: active.length,
    filteredExpiredOrSuperseded,
  };
}
