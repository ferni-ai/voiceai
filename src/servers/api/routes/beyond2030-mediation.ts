/**
 * Beyond-2030 B3 API Route (mounted in `frontier-ontology.ts` behind BTH auth):
 * - POST /api/bth/:userId/mediated-bargaining
 *
 * Bounded via `parseJsonBodySafe` and flag-gated behind `BEYOND2030_MEDIATED_BARGAINING`.
 * @module servers/api/routes/beyond2030-mediation
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  solveMediatedBargaining,
  type MediatedBargainingInput,
  type MediationCandidate,
  type PartyPreferenceProfile,
} from '../../../services/beyond-2030/mediated-bargaining.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const SUBPATH = 'mediated-bargaining';
const SAFE_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const isUnitNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseScores(raw: unknown, issues: readonly string[]): Record<string, number> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const issue of issues) {
    if (!isUnitNum(rec[issue])) return null;
    out[issue] = rec[issue];
  }
  return out;
}

function parseProfile(raw: unknown, issues: readonly string[]): PartyPreferenceProfile | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!isUnitNum(rec.reservationUtility)) return null;
  const issueWeights = parseScores(rec.issueWeights, issues);
  if (!issueWeights) return null;
  return { reservationUtility: rec.reservationUtility, issueWeights };
}

function parseCandidates(raw: unknown, issues: readonly string[]): MediationCandidate[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 64) return null;
  const out: MediationCandidate[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !SAFE_ID_RE.test(rec.id) || seen.has(rec.id)) return null;
    seen.add(rec.id);
    const partyAScores = parseScores(rec.partyAScores, issues);
    const partyBScores = parseScores(rec.partyBScores, issues);
    if (!partyAScores || !partyBScores) return null;
    out.push({ id: rec.id, partyAScores, partyBScores });
  }
  return out;
}

function parseInput(body: Record<string, unknown>): MediatedBargainingInput | null {
  if (
    !Array.isArray(body.issues) ||
    body.issues.length < 1 ||
    body.issues.length > 12 ||
    !body.issues.every((k): k is string => typeof k === 'string' && SAFE_ID_RE.test(k)) ||
    new Set(body.issues).size !== body.issues.length
  ) {
    return null;
  }
  const partyA = parseProfile(body.partyA, body.issues);
  const partyB = parseProfile(body.partyB, body.issues);
  const candidates = parseCandidates(body.candidates, body.issues);
  if (!partyA || !partyB || !candidates) return null;
  return { issues: body.issues, partyA, partyB, candidates };
}

export async function handleBeyond2030MediationRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string
): Promise<boolean> {
  if (subPath !== SUBPATH) return false;
  if (!flagOn('BEYOND2030_MEDIATED_BARGAINING')) return false;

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
    sendJson(res, 400, { error: 'Invalid mediated bargaining payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: solveMediatedBargaining(input) });
  return true;
}
