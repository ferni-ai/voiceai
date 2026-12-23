/**
 * Continuous Recall@K / Precision@K / MRR / NDCG@K Eval Harness
 * for the Hybrid Bi-Temporal Memory Retriever.
 *
 * @module services/frontier-evals/hybrid-bitemporal-eval
 */

import {
  searchBiTemporalHybridMemory,
  type BiTemporalMemoryRecord,
  type HybridRetrievalQuery,
} from './hybrid-bitemporal-retriever.js';

export interface RetrievalEvalCase {
  readonly query: HybridRetrievalQuery;
  readonly relevantIds: readonly string[];
}

export interface RetrievalEvalSummary {
  readonly caseCount: number;
  readonly k: number;
  readonly meanRecallAtK: number;
  readonly meanPrecisionAtK: number;
  readonly mrr: number;
  readonly meanNdcgAtK: number;
  readonly passedGate: boolean;
}

const DEFAULT_EVAL_K = 5;

/**
 * Evaluate continuous Recall@K, Precision@K, MRR, and NDCG@K over a labeled suite.
 */
export function evaluateHybridRetrieval(
  corpus: readonly BiTemporalMemoryRecord[],
  cases: readonly RetrievalEvalCase[],
  options: { readonly k?: number; readonly minRecallAtK?: number; readonly minMrr?: number } = {}
): RetrievalEvalSummary {
  const k = Math.max(1, options.k ?? DEFAULT_EVAL_K);
  const minRecallAtK = options.minRecallAtK ?? 0.8;
  const minMrr = options.minMrr ?? 0.7;

  if (cases.length === 0) {
    return {
      caseCount: 0,
      k,
      meanRecallAtK: 1,
      meanPrecisionAtK: 1,
      mrr: 1,
      meanNdcgAtK: 1,
      passedGate: true,
    };
  }

  let totalRecall = 0;
  let totalPrecision = 0;
  let totalRr = 0;
  let totalNdcg = 0;

  for (const evalCase of cases) {
    const relevant = new Set(evalCase.relevantIds);
    const res = searchBiTemporalHybridMemory(corpus, { ...evalCase.query, topK: k });
    let matched = 0;
    let firstRank = 0;
    let dcg = 0;

    res.hits.forEach((hit, idx) => {
      if (relevant.has(hit.id)) {
        matched += 1;
        if (firstRank === 0) firstRank = idx + 1;
        dcg += 1 / Math.log2(idx + 2);
      }
    });

    const idealCount = Math.min(k, relevant.size);
    let idcg = 0;
    for (let i = 0; i < idealCount; i++) {
      idcg += 1 / Math.log2(i + 2);
    }

    totalRecall += relevant.size > 0 ? matched / relevant.size : 1;
    totalPrecision += matched / k;
    totalRr += firstRank > 0 ? 1 / firstRank : 0;
    totalNdcg += idcg > 0 ? dcg / idcg : 1;
  }

  const meanRecallAtK = Number((totalRecall / cases.length).toFixed(4));
  const meanPrecisionAtK = Number((totalPrecision / cases.length).toFixed(4));
  const mrr = Number((totalRr / cases.length).toFixed(4));
  const meanNdcgAtK = Number((totalNdcg / cases.length).toFixed(4));

  return {
    caseCount: cases.length,
    k,
    meanRecallAtK,
    meanPrecisionAtK,
    mrr,
    meanNdcgAtK,
    passedGate: meanRecallAtK >= minRecallAtK && mrr >= minMrr,
  };
}
