/**
 * Frontier Perceptual Audio MOS & WebRTC Telemetry Route:
 * - POST /api/v1/admin/diagnostics/audio-mos-correlate
 *
 * Mounted inside `handleAdminDiagnosticsRoutes` AFTER `requireAdmin`.
 *
 * @module servers/api/routes/frontier-audio-mos
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  correlatePerceptualAudioQuality,
  type AudioTurnSample,
} from '../../../services/platform/audio-mos-correlator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseSample(raw: unknown): AudioTurnSample | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.turnId !== 'string' ||
    !isFiniteNumber(rec.jitterMs) ||
    !isFiniteNumber(rec.packetLossPct) ||
    !isFiniteNumber(rec.concealedAudioRatio) ||
    !isFiniteNumber(rec.rttMs) ||
    !isFiniteNumber(rec.glassToGlassMs)
  ) {
    return null;
  }

  return {
    turnId: rec.turnId,
    jitterMs: rec.jitterMs,
    packetLossPct: rec.packetLossPct,
    concealedAudioRatio: rec.concealedAudioRatio,
    rttMs: rec.rttMs,
    glassToGlassMs: rec.glassToGlassMs,
    bitrateKbps: isFiniteNumber(rec.bitrateKbps) ? rec.bitrateKbps : undefined,
    measuredMos: isFiniteNumber(rec.measuredMos) ? rec.measuredMos : undefined,
  };
}

export async function handleFrontierAudioMosRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/v1/admin/diagnostics/audio-mos-correlate') return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (typeof body.sessionId !== 'string' || body.sessionId.trim().length === 0) {
    sendJson(res, 400, { error: 'sessionId is required' });
    return true;
  }
  if (!Array.isArray(body.samples) || body.samples.length > 500) {
    sendJson(res, 400, { error: 'samples must be an array of at most 500 turns' });
    return true;
  }

  const samples: AudioTurnSample[] = [];
  for (const rawSample of body.samples) {
    const sample = parseSample(rawSample);
    if (sample === null) {
      sendJson(res, 400, { error: 'Invalid turn sample in samples array' });
      return true;
    }
    samples.push(sample);
  }

  const report = correlatePerceptualAudioQuality({
    sessionId: body.sessionId,
    samples,
    minMosTarget: isFiniteNumber(body.minMosTarget) ? body.minMosTarget : undefined,
    maxGlassToGlassMs: isFiniteNumber(body.maxGlassToGlassMs) ? body.maxGlassToGlassMs : undefined,
  });
  sendJson(res, 200, { success: true, report });
  return true;
}
