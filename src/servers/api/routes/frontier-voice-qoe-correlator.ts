/**
 * Frontier Real-Time Perceptual Voice Quality (MOS / UTMOS / RTP) Correlator Route:
 * - POST /api/speech-metrics/qoe-correlator
 *
 * Mounted inside `handleSpeechMetricsRoutes` AFTER CORS, rate limiting, and
 * verified admin auth (`requireAuth(..., { requireAdmin: true })`).
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure voice QoE correlator directly
import {
  correlateVoiceQoe,
  type VoiceQoeThresholds,
  type VoiceTurnQoeSample,
} from '../../../services/platform/voice-qoe-correlator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
  });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

const SAMPLE_NUM_FIELDS = [
  'timestampMs',
  'mosScore',
  'rtpJitterMs',
  'packetLossPct',
  'concealedAudioPct',
  'sttMs',
  'llmTtftMs',
  'ttsTtfbMs',
  'networkRttMs',
] as const;

function parseSample(raw: unknown): VoiceTurnQoeSample | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.turnId !== 'string' || o.turnId.trim().length === 0 || o.turnId.length > 128) {
    return null;
  }
  for (const key of SAMPLE_NUM_FIELDS) {
    if (!isFiniteNum(o[key])) return null;
  }
  return {
    turnId: o.turnId,
    timestampMs: o.timestampMs as number,
    mosScore: o.mosScore as number,
    rtpJitterMs: o.rtpJitterMs as number,
    packetLossPct: o.packetLossPct as number,
    concealedAudioPct: o.concealedAudioPct as number,
    sttMs: o.sttMs as number,
    llmTtftMs: o.llmTtftMs as number,
    ttsTtfbMs: o.ttsTtfbMs as number,
    networkRttMs: o.networkRttMs as number,
  };
}

function parseThresholds(raw: unknown): VoiceQoeThresholds | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  return {
    minHealthyMos: isFiniteNum(o.minHealthyMos) ? o.minHealthyMos : undefined,
    maxGlassToGlassMs: isFiniteNum(o.maxGlassToGlassMs) ? o.maxGlassToGlassMs : undefined,
    maxJitterMs: isFiniteNum(o.maxJitterMs) ? o.maxJitterMs : undefined,
    maxPacketLossPct: isFiniteNum(o.maxPacketLossPct) ? o.maxPacketLossPct : undefined,
    maxConcealedPct: isFiniteNum(o.maxConcealedPct) ? o.maxConcealedPct : undefined,
  };
}

export async function handleVoiceQoeCorrelatorRoute(
  req: IncomingMessage,
  res: ServerResponse,
  method: string
): Promise<boolean> {
  if (method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed', allowedMethods: ['POST'] });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (!Array.isArray(body.samples) || body.samples.length > 500) {
    sendJson(res, 400, { error: 'samples must be an array of up to 500 voice turns' });
    return true;
  }

  const samples: VoiceTurnQoeSample[] = [];
  for (const item of body.samples) {
    const sample = parseSample(item);
    if (!sample) {
      sendJson(res, 400, { error: 'Invalid voice QoE turn sample' });
      return true;
    }
    samples.push(sample);
  }

  const report = correlateVoiceQoe(samples, parseThresholds(body.thresholds));
  sendJson(res, 200, { success: true, data: report });
  return true;
}
