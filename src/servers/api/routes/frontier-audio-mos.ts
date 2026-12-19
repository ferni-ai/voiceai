/**
 * Frontier Admin Route: Perceptual Audio Quality (UTMOS/NISQA) & WebRTC RTP Correlator.
 *
 * Mounted behind `requireAdmin` at `POST /api/debug/audio-mos-correlate`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  correlatePerceptualAudioTelemetry,
  type AudioTurnTelemetrySample,
} from '../../../services/platform/perceptual-audio-telemetry.js';

interface AudioMosCorrelateBody {
  samples?: unknown;
}

function parseSamples(raw: unknown): AudioTurnTelemetrySample[] | null {
  if (!Array.isArray(raw)) return null;
  const parsed: AudioTurnTelemetrySample[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const c = item as Record<string, unknown>;
    if (
      typeof c.turnId !== 'string' ||
      typeof c.utmosScore !== 'number' ||
      typeof c.nisqaIntelligibility !== 'number' ||
      typeof c.rtpJitterMs !== 'number' ||
      typeof c.packetLossPct !== 'number' ||
      typeof c.concealedAudioRatio !== 'number' ||
      typeof c.turnLatencyMs !== 'number'
    ) {
      return null;
    }
    parsed.push({
      turnId: c.turnId,
      utmosScore: c.utmosScore,
      nisqaIntelligibility: c.nisqaIntelligibility,
      rtpJitterMs: c.rtpJitterMs,
      packetLossPct: c.packetLossPct,
      concealedAudioRatio: c.concealedAudioRatio,
      turnLatencyMs: c.turnLatencyMs,
    });
  }
  return parsed;
}

export async function handleFrontierAudioMosRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<AudioMosCorrelateBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const samples = parseSamples(body.samples);
  if (samples === null) {
    sendError(res, 'samples must be an array of AudioTurnTelemetrySample records', 400);
    return true;
  }

  const report = correlatePerceptualAudioTelemetry(samples);
  sendJSON(res, { report });
  return true;
}
