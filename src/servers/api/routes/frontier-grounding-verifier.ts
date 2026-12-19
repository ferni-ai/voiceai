/**
 * Frontier Conversational Grounding & Provenance Citation Verifier HTTP Route.
 *
 * Exposes `POST /auth/frontier/grounding-verifier` (admin-gated) for
 * deterministic pre-TTS verification of candidate spoken claims against
 * bi-temporal memory and tool evidence spans.
 *
 * @module servers/api/routes/frontier-grounding-verifier
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure grounding verifier directly
import {
  DEFAULT_GROUNDING_POLICY,
  verifyConversationalGrounding,
  type EvidenceSpan,
  type GroundingPolicy,
  type GroundingVerificationReport,
  type SpokenClaimCandidate,
} from '../../../services/platform/grounding-citation-verifier.js';

const EvidenceSchema = z.object({
  evidenceId: z.string().min(1),
  text: z.string().min(1),
  sourceKind: z.enum(['memory', 'tool', 'calendar', 'profile']),
  validFromMs: z.number().int().min(0),
  validToMs: z.number().int().min(0).nullable(),
  confidence: z.number().min(0).max(1),
});

const ClaimSchema = z.object({
  claimId: z.string().min(1),
  text: z.string().min(1),
  claimKind: z.enum(['memory_fact', 'tool_result', 'temporal_commitment', 'general_empathy']),
  citedEvidenceIds: z.array(z.string().min(1)).max(20),
});

const PolicyOverrideSchema = z
  .object({
    minTokenOverlap: z.number().min(0).max(1).optional(),
    minEvidenceConfidence: z.number().min(0).max(1).optional(),
    maxUnsupportedBeforeRepair: z.number().int().min(1).optional(),
    allowStaleMemoryHedge: z.boolean().optional(),
  })
  .optional();

const RequestSchema = z.object({
  turnId: z.string().min(1),
  nowMs: z.number().int().min(0),
  claims: z.array(ClaimSchema).min(1).max(30),
  evidence: z.array(EvidenceSchema).max(100),
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierGroundingVerifierRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/auth/frontier/grounding-verifier' || req.method !== 'POST') {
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
    sendError(res, 'Invalid grounding verification payload', 400);
    return true;
  }

  const { turnId, nowMs, claims, evidence, policyOverrides } = parsed.data;
  const policy: GroundingPolicy = {
    ...DEFAULT_GROUNDING_POLICY,
    ...(policyOverrides ?? {}),
  };
  const report: GroundingVerificationReport = verifyConversationalGrounding({
    turnId,
    nowMs,
    claims: claims as SpokenClaimCandidate[],
    evidence: evidence as EvidenceSpan[],
    policy,
  });

  sendJSON(res, { ok: true, report });
  return true;
}
