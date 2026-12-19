/**
 * Horizon-Zero H1 API Route (mounted synchronously in `frontier-mrt.ts`):
 * - POST /wearables/horizon0/vocal-biomarkers
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_VOCAL_BIOMARKERS` (default `off`).
 * @module servers/api/routes/horizon0-vocal-biomarkers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  extractVocalBiomarkers,
  type VocalBiomarkerBaseline,
  type VocalBiomarkerInput,
} from '../../../services/horizon-zero/vocal-biomarker-dsp.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const PATHNAME = '/wearables/horizon0/vocal-biomarkers';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseBaseline(raw: unknown): VocalBiomarkerBaseline | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (
    !isNum(r.f0Hz) ||
    r.f0Hz < 60 ||
    r.f0Hz > 400 ||
    !isNum(r.jitterPct) ||
    r.jitterPct < 0 ||
    r.jitterPct > 20 ||
    !isNum(r.shimmerPct) ||
    r.shimmerPct < 0 ||
    r.shimmerPct > 50 ||
    !isNum(r.hnrDb) ||
    r.hnrDb < -5 ||
    r.hnrDb > 40
  ) {
    return null;
  }
  return { f0Hz: r.f0Hz, jitterPct: r.jitterPct, shimmerPct: r.shimmerPct, hnrDb: r.hnrDb };
}

function parseInput(body: Record<string, unknown>): VocalBiomarkerInput | null {
  if (!isNum(body.sampleRateHz) || body.sampleRateHz < 8000 || body.sampleRateHz > 48000) {
    return null;
  }
  if (
    !Array.isArray(body.pcmSamples) ||
    body.pcmSamples.length < 1600 ||
    body.pcmSamples.length > 32000 ||
    !body.pcmSamples.every((s): s is number => isNum(s) && s >= -1 && s <= 1)
  ) {
    return null;
  }
  let baseline: VocalBiomarkerBaseline | undefined;
  if (body.baseline !== undefined) {
    const b = parseBaseline(body.baseline);
    if (!b) return null;
    baseline = b;
  }
  return {
    sampleRateHz: body.sampleRateHz,
    pcmSamples: body.pcmSamples,
    ...(baseline ? { baseline } : {}),
  };
}

export async function handleHorizon0VocalBiomarkersRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_VOCAL_BIOMARKERS')) return false;

  if (!getVerifiedUserId(req)) {
    sendJson(res, 401, { error: 'Unauthorized' });
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid vocal biomarker PCM payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: extractVocalBiomarkers(input) });
  return true;
}
