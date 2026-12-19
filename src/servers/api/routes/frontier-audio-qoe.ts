/**
 * Frontier Real-Time Audio QoE & Adaptive Recovery HTTP Route.
 *
 * Exposes `POST /auth/frontier/audio-qoe-recovery` (admin-gated) for
 * deterministic evaluation of perceptual audio quality (UTMOS/MOS) and
 * WebRTC RTP transport telemetry into closed-loop voice recovery directives.
 *
 * @module servers/api/routes/frontier-audio-qoe
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure audio QoE controller directly
import {
  DEFAULT_AUDIO_QOE_POLICY,
  evaluateAudioQoeRecovery,
  type AudioQoePolicy,
  type AudioQoeRecoveryDirective,
  type LiveAudioQoeSnapshot,
} from '../../../services/platform/audio-qoe-recovery.js';

const SnapshotSchema = z.object({
  callId: z.string().min(1),
  utmosScore: z.number().min(1).max(5),
  rtpJitterMs: z.number().min(0),
  packetLossPct: z.number().min(0).max(100),
  concealedAudioRatio: z.number().min(0).max(1),
  roundTripTimeMs: z.number().min(0),
  consecutiveDegradedTurns: z.number().int().min(0),
});

const PolicyOverrideSchema = z
  .object({
    minHealthyMos: z.number().min(1).max(5).optional(),
    criticalMos: z.number().min(1).max(5).optional(),
    maxHealthyJitterMs: z.number().min(1).optional(),
    maxHealthyPacketLossPct: z.number().min(0).max(100).optional(),
    criticalPacketLossPct: z.number().min(0).max(100).optional(),
    maxHealthyConcealedRatio: z.number().min(0).max(1).optional(),
    maxHealthyRttMs: z.number().min(1).optional(),
    checkInTriggerConsecutiveTurns: z.number().int().min(1).optional(),
  })
  .optional();

const RequestSchema = z.object({
  snapshot: SnapshotSchema,
  policyOverrides: PolicyOverrideSchema,
});

export async function handleFrontierAudioQoeRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/auth/frontier/audio-qoe-recovery' || req.method !== 'POST') {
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
    sendError(res, 'Invalid audio QoE payload', 400);
    return true;
  }

  const { snapshot, policyOverrides } = parsed.data;
  const policy: AudioQoePolicy = {
    ...DEFAULT_AUDIO_QOE_POLICY,
    ...(policyOverrides ?? {}),
  };
  const directive: AudioQoeRecoveryDirective = evaluateAudioQoeRecovery(
    snapshot as LiveAudioQoeSnapshot,
    policy
  );

  sendJSON(res, { ok: true, directive });
  return true;
}
