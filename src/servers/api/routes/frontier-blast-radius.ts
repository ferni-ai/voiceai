/**
 * Frontier Tool-Plan Blast-Radius Dry-Run HTTP Route.
 *
 * Exposes `POST /auth/frontier/tool-blast-radius` (admin-gated) for
 * deterministic pre-flight dry-run simulation of multi-step tool plans.
 *
 * @module servers/api/routes/frontier-blast-radius
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure blast-radius simulator directly
import {
  DEFAULT_BLAST_RADIUS_POLICY,
  simulateToolPlanBlastRadius,
  type BlastRadiusPolicy,
  type BlastRadiusSimulationResult,
  type PlannedToolStep,
} from '../../../services/platform/tool-plan-blast-radius.js';

const StepSchema = z.object({
  stepId: z.string().min(1),
  toolName: z.string().min(1),
  summary: z.string().min(1),
  riskTier: z.enum(['T0', 'T1', 'T2', 'T3']),
  reversible: z.boolean(),
  externalRecipientsCount: z.number().int().min(0),
  financialImpactUsd: z.number().min(0),
  touchesSensitiveData: z.boolean(),
  dependsOnStepIds: z.array(z.string().min(1)).optional(),
  bypassesActionGate: z.boolean().optional(),
});

const PolicyOverrideSchema = z
  .object({
    autoExecuteMaxScore: z.number().min(0).max(100).optional(),
    singleConfirmMaxScore: z.number().min(0).max(100).optional(),
    maxSingleConfirmFinancialUsd: z.number().min(0).optional(),
    maxSingleConfirmRecipients: z.number().int().min(0).optional(),
    criticalFinancialUsd: z.number().min(0).optional(),
    criticalRecipientsCount: z.number().int().min(1).optional(),
    cascadeMultiplierPerUnsafeDep: z.number().min(0).max(2).optional(),
  })
  .optional();

const RequestSchema = z.object({
  planId: z.string().min(1),
  steps: z.array(StepSchema).min(1).max(30),
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierBlastRadiusRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/auth/frontier/tool-blast-radius' || req.method !== 'POST') {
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
    sendError(res, 'Invalid tool blast-radius payload', 400);
    return true;
  }

  const { planId, steps, policyOverrides } = parsed.data;
  const policy: BlastRadiusPolicy = {
    ...DEFAULT_BLAST_RADIUS_POLICY,
    ...(policyOverrides ?? {}),
  };
  const simulation: BlastRadiusSimulationResult = simulateToolPlanBlastRadius(
    planId,
    steps as PlannedToolStep[],
    policy
  );

  sendJSON(res, { ok: true, simulation });
  return true;
}
