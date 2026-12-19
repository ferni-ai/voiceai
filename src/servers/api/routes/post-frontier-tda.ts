/**
 * Post-Frontier P2 API Routes (mounted inside `handleWearablesRoutes`):
 * - POST /wearables/post-frontier/life-cycles — exact H1 persistent homology
 *   detector for recurring biometric/behavioral life cycles.
 * - POST /wearables/post-frontier/conformal-interval — distribution-free
 *   Adaptive Conformal Inference (ACI) uncertainty band.
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`,
 * and gated behind `POST_FRONTIER_TDA_CONFORMAL` (default `off`).
 *
 * @module servers/api/routes/post-frontier-tda
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  calibrateConformalInterval,
  detectLifeCyclesTda,
  type ConformalIntervalInput,
  type LifeTrajectoryPoint,
} from '../../../services/post-frontier/tda-conformal-engine.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const LIFE_CYCLES_PATH = '/wearables/post-frontier/life-cycles';
const CONFORMAL_PATH = '/wearables/post-frontier/conformal-interval';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseTrajectoryPoints(raw: unknown): LifeTrajectoryPoint[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 90) return null;
  const out: LifeTrajectoryPoint[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const p = item as Record<string, unknown>;
    if (
      !isFiniteNum(p.dayIndex) ||
      !isFiniteNum(p.energy) ||
      !isFiniteNum(p.stress) ||
      !isFiniteNum(p.sleepHours) ||
      !isFiniteNum(p.socialConnection) ||
      !isFiniteNum(p.workLoad)
    ) {
      return null;
    }
    out.push({
      dayIndex: p.dayIndex,
      energy: p.energy,
      stress: p.stress,
      sleepHours: p.sleepHours,
      socialConnection: p.socialConnection,
      workLoad: p.workLoad,
    });
  }
  return out;
}

function parseConformalInput(body: Record<string, unknown>): ConformalIntervalInput | null {
  if (!isFiniteNum(body.pointForecast)) return null;
  if (
    !Array.isArray(body.historicalResiduals) ||
    body.historicalResiduals.length < 4 ||
    body.historicalResiduals.length > 500
  ) {
    return null;
  }
  const residuals: number[] = [];
  for (const r of body.historicalResiduals) {
    if (!isFiniteNum(r)) return null;
    residuals.push(r);
  }
  if (body.targetAlpha !== undefined && !isFiniteNum(body.targetAlpha)) return null;
  if (body.stepSizeGamma !== undefined && !isFiniteNum(body.stepSizeGamma)) return null;
  if (body.windowSize !== undefined && !isFiniteNum(body.windowSize)) return null;

  return {
    pointForecast: body.pointForecast,
    historicalResiduals: residuals,
    ...(body.targetAlpha !== undefined ? { targetAlpha: body.targetAlpha } : {}),
    ...(body.stepSizeGamma !== undefined ? { stepSizeGamma: body.stepSizeGamma } : {}),
    ...(body.windowSize !== undefined ? { windowSize: body.windowSize } : {}),
  };
}

export async function handlePostFrontierTdaRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== LIFE_CYCLES_PATH && pathname !== CONFORMAL_PATH) return false;
  if (!flagOn('POST_FRONTIER_TDA_CONFORMAL')) return false;

  const userId = getVerifiedUserId(req);
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' });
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
  const body = parsed as Record<string, unknown>;

  if (pathname === LIFE_CYCLES_PATH) {
    const points = parseTrajectoryPoints(body.points);
    if (!points) {
      sendJson(res, 400, { error: 'Invalid trajectory points payload' });
      return true;
    }
    const analysis = detectLifeCyclesTda(points);
    sendJson(res, 200, { success: true, analysis });
    return true;
  }

  const input = parseConformalInput(body);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid conformal interval payload' });
    return true;
  }
  const interval = calibrateConformalInterval(input);
  sendJson(res, 200, { success: true, interval });
  return true;
}
