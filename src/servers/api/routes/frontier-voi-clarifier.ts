/**
 * Frontier Attention-Budgeted VoI Clarifier HTTP Route.
 *
 * Exposes `POST /api/apple-health/voi-clarifier` (admin-gated) for deterministic
 * Value-of-Information proactivity & single-turn clarification evaluation.
 *
 * @module servers/api/routes/frontier-voi-clarifier
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure VoI clarifier policy engine directly
import {
  DEFAULT_VOI_CLARIFIER_POLICY,
  evaluateVoiClarifier,
  type AttentionBudgetState,
  type ProposedActionCandidate,
  type VoiClarifierPolicy,
} from '../../../services/proactive/voi-clarifier-engine.js';

const BudgetSchema = z.object({
  remainingBudget: z.number().min(0).max(1),
  recentInterruptionsInWindow: z.number().int().min(0),
  cognitiveLoad: z.number().min(0).max(1),
  quietHours: z.boolean(),
  inDeepFocus: z.boolean(),
});

const CandidateSchema = z.object({
  actionId: z.string().min(1),
  summary: z.string().min(1),
  uncertaintyEntropy: z.number().min(0).max(1),
  consequenceSeverity: z.number().min(0).max(1),
  reversibility: z.number().min(0).max(1),
  deferrable: z.boolean(),
  clarifyingQuestion: z.string().min(1).optional(),
  clarifierOptions: z.array(z.string().min(1)).max(10).optional(),
});

const PolicyOverrideSchema = z
  .object({
    autoActMaxUncertainty: z.number().min(0).max(1).optional(),
    autoActMinReversibility: z.number().min(0).max(1).optional(),
    autoActMaxSeverity: z.number().min(0).max(1).optional(),
    interruptionDecayPerAsk: z.number().min(0).max(1).optional(),
    baseInterruptionCost: z.number().min(0).max(1).optional(),
    quietHoursPenalty: z.number().min(1).max(10).optional(),
    deepFocusPenalty: z.number().min(1).max(10).optional(),
    minBudgetToInterrupt: z.number().min(0).max(1).optional(),
    urgentOverrideSeverity: z.number().min(0).max(1).optional(),
    clarifyMinNetVoi: z.number().min(-1).max(1).optional(),
    suppressBelowVoi: z.number().min(0).max(1).optional(),
    clarifierBudgetDebit: z.number().min(0).max(1).optional(),
    maxClarifierOptions: z.number().int().min(1).max(5).optional(),
  })
  .optional();

const RequestSchema = z.object({
  candidate: CandidateSchema,
  budget: BudgetSchema,
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierVoiClarifierRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/apple-health/voi-clarifier' || req.method !== 'POST') {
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
    sendError(res, 'Invalid VoI clarifier payload', 400);
    return true;
  }

  const policy: VoiClarifierPolicy = {
    ...DEFAULT_VOI_CLARIFIER_POLICY,
    ...(parsed.data.policyOverrides ?? {}),
  };
  const { candidate, budget } = parsed.data;
  const decision = evaluateVoiClarifier(
    candidate as ProposedActionCandidate,
    budget as AttentionBudgetState,
    policy
  );

  sendJSON(res, { ok: true, decision });
  return true;
}
