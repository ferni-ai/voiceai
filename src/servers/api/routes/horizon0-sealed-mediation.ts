/**
 * Horizon-Zero H3 API Route (mounted synchronously in `ambient-mode.ts` after verified auth):
 * - POST /api/ambient-mode/horizon0/sealed-mediation
 *
 * Actions: `create` | `submit` | `status`. Enforces per-participant auth isolation
 * using the verified caller `userId` and default-off `HORIZON0_SEALED_MEDIATION`.
 * @module servers/api/routes/horizon0-sealed-mediation
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  defaultSealedMediationCoordinator,
  type SealedCandidate,
  type SealedMediationCoordinator,
  type SealedPartyProfile,
} from '../../../services/horizon-zero/sealed-mediation-session.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/ambient-mode/horizon0/sealed-mediation';
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const SESSION_ID_RE = /^[a-f0-9]{32}$/;
const isUnit = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseScores(raw: unknown, issues: readonly string[]): Record<string, number> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const k of issues) {
    if (!isUnit(r[k])) return null;
    out[k] = r[k];
  }
  return out;
}

function parseCreate(body: Record<string, unknown>, callerUserId: string) {
  if (
    typeof body.partyBUserId !== 'string' ||
    !SAFE_ID_RE.test(body.partyBUserId) ||
    body.partyBUserId === callerUserId
  ) {
    return null;
  }
  if (
    !Array.isArray(body.issues) ||
    body.issues.length < 1 ||
    body.issues.length > 12 ||
    !body.issues.every((k): k is string => typeof k === 'string' && SAFE_ID_RE.test(k)) ||
    new Set(body.issues).size !== body.issues.length
  ) {
    return null;
  }
  if (
    !Array.isArray(body.candidates) ||
    body.candidates.length < 1 ||
    body.candidates.length > 32
  ) {
    return null;
  }
  const candidates: SealedCandidate[] = [];
  const seen = new Set<string>();
  for (const item of body.candidates) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !SAFE_ID_RE.test(r.id) || seen.has(r.id)) return null;
    seen.add(r.id);
    const partyAScores = parseScores(r.partyAScores, body.issues);
    const partyBScores = parseScores(r.partyBScores, body.issues);
    if (!partyAScores || !partyBScores) return null;
    candidates.push({ id: r.id, partyAScores, partyBScores });
  }
  return { partyBUserId: body.partyBUserId, issues: body.issues, candidates };
}

function parseProfile(raw: unknown): SealedPartyProfile | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!isUnit(r.reservationUtility)) return null;
  if (
    typeof r.issueWeights !== 'object' ||
    r.issueWeights === null ||
    Array.isArray(r.issueWeights)
  ) {
    return null;
  }
  const entries = Object.entries(r.issueWeights as Record<string, unknown>);
  if (entries.length < 1 || entries.length > 12) return null;
  const issueWeights: Record<string, number> = {};
  for (const [k, v] of entries) {
    if (!SAFE_ID_RE.test(k) || !isUnit(v)) return null;
    issueWeights[k] = v;
  }
  return { reservationUtility: r.reservationUtility, issueWeights };
}

export async function handleHorizon0SealedMediationRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  callerUserId: string,
  coordinator: SealedMediationCoordinator = defaultSealedMediationCoordinator
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_SEALED_MEDIATION')) return false;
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

  if (body.action === 'create') {
    const spec = parseCreate(body, callerUserId);
    if (!spec) {
      sendJson(res, 400, { error: 'Invalid sealed mediation session spec' });
      return true;
    }
    const view = coordinator.createSession(
      callerUserId,
      spec.partyBUserId,
      spec.issues,
      spec.candidates
    );
    sendJson(res, 200, { success: true, session: view });
    return true;
  }

  if (typeof body.sessionId !== 'string' || !SESSION_ID_RE.test(body.sessionId)) {
    sendJson(res, 400, { error: 'Invalid sessionId' });
    return true;
  }

  if (body.action === 'submit') {
    const profile = parseProfile(body.profile);
    if (!profile) {
      sendJson(res, 400, { error: 'Invalid participant preference profile' });
      return true;
    }
    const result = coordinator.submitProfile(body.sessionId, callerUserId, profile);
    if (!result.ok) {
      sendJson(res, result.code, { error: 'Session submission denied' });
      return true;
    }
    sendJson(res, 200, { success: true, session: result.view });
    return true;
  }

  if (body.action === 'status') {
    const result = coordinator.getStatus(body.sessionId, callerUserId);
    if (!result.ok) {
      sendJson(res, result.code, { error: 'Session access denied' });
      return true;
    }
    sendJson(res, 200, { success: true, session: result.view });
    return true;
  }

  sendJson(res, 400, { error: 'Invalid sealed mediation action' });
  return true;
}
