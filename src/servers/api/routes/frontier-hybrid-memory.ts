/**
 * Frontier Hybrid Bi-Temporal Memory Retrieval & Eval HTTP Routes.
 *
 * Exposes admin-gated dry-run retrieval & Recall@K/Precision@K/MRR/NDCG@K
 * evaluation endpoints backed by `hybrid-bitemporal-retriever.ts`.
 *
 * @module servers/api/routes/frontier-hybrid-memory
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route calls frontier evals engine directly
import {
  evaluateHybridRetrieval,
  type RetrievalEvalCase,
} from '../../../services/frontier-evals/hybrid-bitemporal-eval.js';
// eslint-disable-next-line no-restricted-imports -- L5 route calls frontier evals engine directly
import {
  searchBiTemporalHybridMemory,
  type BiTemporalMemoryRecord,
  type HybridRetrievalQuery,
} from '../../../services/frontier-evals/hybrid-bitemporal-retriever.js';

const RecordSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  embedding: z.array(z.number()).optional(),
  validFromMs: z.number(),
  validToMs: z.number().nullable().optional(),
  supersededBy: z.string().nullable().optional(),
  recordedAtMs: z.number(),
  tags: z.array(z.string()).optional(),
});

const QuerySchema = z.object({
  text: z.string().min(1),
  embedding: z.array(z.number()).optional(),
  asOfMs: z.number(),
  topK: z.number().int().min(1).max(50).optional(),
  rrfK: z.number().min(1).max(200).optional(),
  denseWeight: z.number().min(0).max(1).optional(),
  bm25Weight: z.number().min(0).max(1).optional(),
  recencyHalfLifeDays: z.number().min(1).max(3650).optional(),
  recencyWeight: z.number().min(0).max(1).optional(),
  requiredTags: z.array(z.string()).optional(),
});

const SearchPayloadSchema = z.object({
  corpus: z.array(RecordSchema).max(500),
  query: QuerySchema,
});

const EvalPayloadSchema = z.object({
  corpus: z.array(RecordSchema).max(500),
  cases: z
    .array(
      z.object({
        query: QuerySchema,
        relevantIds: z.array(z.string().min(1)),
      })
    )
    .max(100),
  k: z.number().int().min(1).max(50).optional(),
  minRecallAtK: z.number().min(0).max(1).optional(),
  minMrr: z.number().min(0).max(1).optional(),
});

export async function handleFrontierHybridMemoryRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const isSearch = pathname === '/api/frontier/hybrid-memory-search' && req.method === 'POST';
  const isEval = pathname === '/api/frontier/hybrid-memory-eval' && req.method === 'POST';
  if (!isSearch && !isEval) return false;

  const admin = await requireAdmin(req, res);
  if (!admin) return true;

  let rawBody: unknown;
  try {
    rawBody = await parseBody<unknown>(req);
  } catch {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  if (isSearch) {
    const parsed = SearchPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      sendError(res, 'Invalid hybrid memory search payload', 400);
      return true;
    }
    const result = searchBiTemporalHybridMemory(
      parsed.data.corpus as readonly BiTemporalMemoryRecord[],
      parsed.data.query as HybridRetrievalQuery
    );
    sendJSON(res, { ok: true, result });
    return true;
  }

  const parsed = EvalPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendError(res, 'Invalid hybrid memory eval payload', 400);
    return true;
  }
  const summary = evaluateHybridRetrieval(
    parsed.data.corpus as readonly BiTemporalMemoryRecord[],
    parsed.data.cases as readonly RetrievalEvalCase[],
    {
      k: parsed.data.k,
      minRecallAtK: parsed.data.minRecallAtK,
      minMrr: parsed.data.minMrr,
    }
  );
  sendJSON(res, { ok: true, summary });
  return true;
}
