/**
 * Beyond-2030 B4 API Route (mounted in `frontier-sleep.ts`):
 * - POST /api/twin/circadian-oscillator
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `BEYOND2030_CIRCADIAN_OSCILLATOR`.
 * @module servers/api/routes/beyond2030-circadian
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateCircadianOscillator,
  type CircadianOscillatorInput,
  type LightExposureAnchor,
} from '../../../services/beyond-2030/circadian-oscillator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/twin/circadian-oscillator';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseLight(raw: unknown): LightExposureAnchor | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    !isNum(rec.hour) ||
    rec.hour < 0 ||
    rec.hour >= 24 ||
    !isNum(rec.durationHours) ||
    rec.durationHours < 0 ||
    rec.durationHours > 6 ||
    !isNum(rec.intensity01) ||
    rec.intensity01 < 0 ||
    rec.intensity01 > 1
  ) {
    return null;
  }
  return { hour: rec.hour, durationHours: rec.durationHours, intensity01: rec.intensity01 };
}

function parseInput(body: Record<string, unknown>): CircadianOscillatorInput | null {
  if (
    !isNum(body.wakeHour) ||
    body.wakeHour < 0 ||
    body.wakeHour >= 24 ||
    !isNum(body.sleepDebtHours) ||
    body.sleepDebtHours < 0 ||
    body.sleepDebtHours > 12
  ) {
    return null;
  }
  if (
    body.cbtMinHour !== undefined &&
    (!isNum(body.cbtMinHour) || body.cbtMinHour < 0 || body.cbtMinHour >= 24)
  ) {
    return null;
  }
  let lightExposure: LightExposureAnchor | undefined;
  if (body.lightExposure !== undefined) {
    const parsedLight = parseLight(body.lightExposure);
    if (!parsedLight) return null;
    lightExposure = parsedLight;
  }
  return {
    wakeHour: body.wakeHour,
    sleepDebtHours: body.sleepDebtHours,
    ...(body.cbtMinHour !== undefined ? { cbtMinHour: body.cbtMinHour } : {}),
    ...(lightExposure ? { lightExposure } : {}),
  };
}

export async function handleBeyond2030CircadianRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('BEYOND2030_CIRCADIAN_OSCILLATOR')) return false;

  const auth = await requireAuth(req, res);
  if (!auth) return true;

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
    sendJson(res, 400, { error: 'Invalid circadian oscillator payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: evaluateCircadianOscillator(input) });
  return true;
}
