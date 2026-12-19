/**
 * Frontier Closed-Loop Canary Rollback Gate HTTP Route.
 *
 * Exposes `POST /api/frontier/canary-gate` (admin-gated) for deterministic
 * canary promotion/hold/rollback evaluation over live Audio QoE, eval flywheel,
 * and mSPRT guardrail telemetry.
 *
 * @module servers/api/routes/frontier-canary-gate
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts deployment canary gate directly
import {
  DEFAULT_CANARY_GATE_POLICY,
  evaluateCanaryGate,
  type CanaryGatePolicy,
  type CanaryHealthSnapshot,
} from '../../../services/deployment/canary-rollback-controller.js';

const SnapshotSchema = z.object({
  releaseId: z.string().min(1),
  canaryTrafficPct: z.number().min(0).max(100),
  elapsedMinutes: z.number().min(0),
  errorRatePct: z.number().min(0).max(100),
  baselineErrorRatePct: z.number().min(0).max(100),
  audioQoe: z.object({
    sampleCount: z.number().int().min(0),
    meanMos: z.number().min(1).max(5),
    rtpPacketLossPct: z.number().min(0).max(100),
    p95GlassToGlassMs: z.number().min(0),
  }),
  evalFlywheel: z.object({
    sampleCount: z.number().int().min(0),
    safetyPassRate: z.number().min(0).max(1),
    empathyScore: z.number().min(0).max(1),
    hallucinationRate: z.number().min(0).max(1),
    voiceNaturalnessScore: z.number().min(0).max(1),
  }),
  sequentialGuardrails: z.object({
    breachedMetrics: z.array(z.string()),
    minAlphaSpentPValue: z.number().min(0).max(1),
  }),
});

const PolicyOverrideSchema = z
  .object({
    minSampleCount: z.number().int().min(1).optional(),
    minElapsedMinutes: z.number().min(0).optional(),
    minAudioMos: z.number().min(1).max(5).optional(),
    maxRtpPacketLossPct: z.number().min(0).max(100).optional(),
    maxP95GlassToGlassMs: z.number().min(50).optional(),
    minSafetyPassRate: z.number().min(0).max(1).optional(),
    minEmpathyScore: z.number().min(0).max(1).optional(),
    maxHallucinationRate: z.number().min(0).max(1).optional(),
    minVoiceNaturalnessScore: z.number().min(0).max(1).optional(),
    maxErrorRateDeltaPct: z.number().min(0).optional(),
    sequentialAlphaThreshold: z.number().min(0).max(1).optional(),
  })
  .optional();

const RequestSchema = z.object({
  snapshot: SnapshotSchema,
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierCanaryGateRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/frontier/canary-gate' || req.method !== 'POST') {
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
    sendError(res, 'Invalid canary gate payload', 400);
    return true;
  }

  const policy: CanaryGatePolicy = {
    ...DEFAULT_CANARY_GATE_POLICY,
    ...(parsed.data.policyOverrides ?? {}),
  };
  const decision = evaluateCanaryGate(parsed.data.snapshot as CanaryHealthSnapshot, policy);
  sendJSON(res, { ok: true, decision });
  return true;
}
