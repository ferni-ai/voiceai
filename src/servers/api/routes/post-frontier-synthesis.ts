/**
 * Post-Frontier P5 API Route (mounted inside `frontier-scm.ts`):
 * - POST /api/ambient-mode/scm/post-frontier/avoidance-voids
 *
 * Authenticated via `getVerifiedUserId`, bounded via `parseJsonBodySafe`,
 * and flag-gated behind `POST_FRONTIER_FULL_SYNTHESIS` (default `off`).
 *
 * @module servers/api/routes/post-frontier-synthesis
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  detectAvoidanceVoidsH2,
  type Point3D,
  type TopicAnchor3D,
} from '../../../services/post-frontier/tda-voids-and-rehearsal.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const VOIDS_PATH = '/api/ambient-mode/scm/post-frontier/avoidance-voids';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPoint3D = (v: unknown): v is Point3D =>
  Array.isArray(v) && v.length === 3 && v.every(isNum);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

export async function handlePostFrontierSynthesisRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== VOIDS_PATH) return false;
  if (!flagOn('POST_FRONTIER_FULL_SYNTHESIS')) return false;

  if (!getVerifiedUserId(req)) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (!isObj(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  if (
    !Array.isArray(parsed.trajectory) ||
    parsed.trajectory.length === 0 ||
    parsed.trajectory.length > 120 ||
    !Array.isArray(parsed.topics) ||
    parsed.topics.length === 0 ||
    parsed.topics.length > 12
  ) {
    sendJson(res, 400, { error: 'Invalid avoidance voids payload' });
    return true;
  }

  const trajectory = parsed.trajectory.filter(isPoint3D);
  if (trajectory.length !== parsed.trajectory.length) {
    sendJson(res, 400, { error: 'All trajectory points must be finite 3D coordinates' });
    return true;
  }

  const topics: TopicAnchor3D[] = [];
  for (const t of parsed.topics) {
    if (!isObj(t) || typeof t.topic !== 'string' || !t.topic.trim() || !isPoint3D(t.centroid)) {
      sendJson(res, 400, { error: 'Invalid topic anchor' });
      return true;
    }
    topics.push({ topic: t.topic, centroid: t.centroid });
  }

  const analysis = detectAvoidanceVoidsH2({
    trajectory,
    topics,
    ...(isNum(parsed.regimeSplitThreshold)
      ? { regimeSplitThreshold: parsed.regimeSplitThreshold }
      : {}),
  });
  sendJson(res, 200, { success: true, analysis });
  return true;
}
