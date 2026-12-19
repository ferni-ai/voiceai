/**
 * Frontier Outcome-Weighted Memory Consolidation HTTP Route.
 *
 * Exposes `POST /auth/frontier/memory-consolidation` (admin-gated) for
 * deterministic evaluation of bi-temporal memory retention, semantic promotion,
 * and contradiction supersession.
 *
 * @module servers/api/routes/frontier-memory-consolidation
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure memory consolidation policy directly
import {
  DEFAULT_CONSOLIDATION_POLICY,
  evaluateMemoryConsolidation,
  type BiTemporalMemoryRecord,
  type ConsolidationPolicy,
  type MemoryConsolidationReport,
} from '../../../services/platform/outcome-weighted-consolidation.js';

const OutcomeSignalSchema = z.enum([
  'helpful_recall',
  'ignored_recall',
  'user_contradicted',
  'goal_progressed',
  'action_completed',
]);

const RecordSchema = z.object({
  memoryId: z.string().min(1),
  factKey: z.string().min(1),
  summary: z.string().min(1),
  tier: z.enum(['episodic', 'semantic']),
  validFromMs: z.number().int().min(0),
  validToMs: z.number().int().min(0).nullable(),
  lastAccessedMs: z.number().int().min(0),
  baseHalfLifeDays: z.number().positive(),
  provenanceConfidence: z.number().min(0).max(1),
  outcomeSignals: z.array(OutcomeSignalSchema).max(50),
});

const PolicyOverrideSchema = z
  .object({
    promoteMinRetentionScore: z.number().min(0).max(1).optional(),
    promoteMinPositiveOutcomes: z.number().int().min(1).optional(),
    archiveBelowRetentionScore: z.number().min(0).max(1).optional(),
    contradictionArchiveThreshold: z.number().int().min(1).optional(),
    minHalfLifeDays: z.number().positive().optional(),
    maxHalfLifeDays: z.number().positive().optional(),
  })
  .optional();

const RequestSchema = z.object({
  nowMs: z.number().int().min(0),
  records: z.array(RecordSchema).min(1).max(100),
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierMemoryConsolidationRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/auth/frontier/memory-consolidation' || req.method !== 'POST') {
    return false;
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return true;

  let rawBody: unknown;
  try {
    rawBody = await parseBody<unknown>(req);
  } catch {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const parsed = RequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendError(res, 'Invalid memory consolidation payload', 400);
    return true;
  }

  const { nowMs, records, policyOverrides } = parsed.data;
  const policy: ConsolidationPolicy = {
    ...DEFAULT_CONSOLIDATION_POLICY,
    ...(policyOverrides ?? {}),
  };
  const report: MemoryConsolidationReport = evaluateMemoryConsolidation(
    records as BiTemporalMemoryRecord[],
    nowMs,
    policy
  );

  sendJSON(res, { ok: true, report });
  return true;
}
