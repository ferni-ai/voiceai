/**
 * Frontier Speculative T0 Prefetch Guard HTTP Route.
 *
 * Exposes `POST /spotify/speculative-prefetch` (admin-gated) for
 * deterministic simulation and policy verification of speculative T0 read
 * prefetching and barge-in / drift cancellation.
 *
 * @module servers/api/routes/frontier-speculative-prefetch
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure speculative prefetch guard directly
import {
  DEFAULT_SPECULATIVE_PREFETCH_POLICY,
  SpeculativePrefetchGuard,
  type PrefetchCandidate,
  type PrefetchPolicy,
} from '../../../services/platform/speculative-prefetch-guard.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure speculative prefetch simulator directly
import {
  simulateSpeculativePrefetchSession,
  type PrefetchSimulationEvent,
} from '../../../services/platform/speculative-prefetch-simulator.js';

const CandidateSchema = z.object({
  turnId: z.string().min(1),
  toolName: z.string().min(1),
  riskTier: z.enum(['T0', 'T1', 'T2', 'T3']),
  idempotent: z.boolean(),
  sideEffectFree: z.boolean(),
  canonicalArgsKey: z.string().min(1),
  partialTranscript: z.string(),
  stabilityScore: z.number().min(0).max(1),
  nowMs: z.number().int().min(0),
});

const EventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('partial'),
    candidate: CandidateSchema,
    payload: z.unknown().optional(),
  }),
  z.object({
    type: z.literal('hypothesis_update'),
    turnId: z.string().min(1),
    transcript: z.string(),
  }),
  z.object({
    type: z.literal('barge_in'),
    turnId: z.string().min(1),
  }),
  z.object({
    type: z.literal('final_turn'),
    turnId: z.string().min(1),
    toolName: z.string().min(1),
    canonicalArgsKey: z.string().min(1),
    finalTranscript: z.string(),
    nowMs: z.number().int().min(0),
  }),
]);

const PolicyOverrideSchema = z
  .object({
    minStabilityScore: z.number().min(0).max(1).optional(),
    minPrefixTokens: z.number().int().min(1).max(20).optional(),
    minHypothesisOverlap: z.number().min(0).max(1).optional(),
    cacheTtlMs: z.number().int().min(100).max(60_000).optional(),
    maxConcurrentPerTurn: z.number().int().min(1).max(10).optional(),
  })
  .optional();

const RequestSchema = z.object({
  events: z.array(EventSchema).min(1).max(50),
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierSpeculativePrefetchRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/spotify/speculative-prefetch' || req.method !== 'POST') {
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
    sendError(res, 'Invalid speculative prefetch payload', 400);
    return true;
  }

  const policy: PrefetchPolicy = {
    ...DEFAULT_SPECULATIVE_PREFETCH_POLICY,
    ...(parsed.data.policyOverrides ?? {}),
  };
  const events: readonly PrefetchSimulationEvent[] = parsed.data.events.map((event) =>
    event.type === 'partial' ? { ...event, candidate: event.candidate as PrefetchCandidate } : event
  );
  const guard = new SpeculativePrefetchGuard(policy);
  const summary = simulateSpeculativePrefetchSession(events, guard);

  sendJSON(res, { ok: true, summary });
  return true;
}
