/**
 * Beyond-2030 B6 API Route (mounted in `frontier-epistemic.ts` behind verified auth):
 * - POST /api/vibe/epistemic-certificate
 *
 * Bounded via `parseJsonBodySafe` and flag-gated behind `BEYOND2030_EPISTEMIC_CERTIFICATES`.
 * @module servers/api/routes/beyond2030-certificates
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  issueEpistemicCertificate,
  type CausalIdentificationTier,
  type ConformalCoverageBand,
  type EpistemicCertificateInput,
  type HistoricalAdviceOutcome,
} from '../../../services/beyond-2030/epistemic-certificates.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/api/vibe/epistemic-certificate';
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const TIERS = new Set<CausalIdentificationTier>([
  'identified_do',
  'confounded_pag',
  'correlational_only',
  'ungrounded',
]);
const isUnitNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseHistory(raw: unknown): HistoricalAdviceOutcome[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const out: HistoricalAdviceOutcome[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    if (!isUnitNum(rec.predictedProb)) return null;
    if (rec.realizedOutcome !== 0 && rec.realizedOutcome !== 1) return null;
    out.push({ predictedProb: rec.predictedProb, realizedOutcome: rec.realizedOutcome });
  }
  return out;
}

function parseBand(raw: unknown): ConformalCoverageBand | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.lower !== 'number' ||
    !Number.isFinite(rec.lower) ||
    typeof rec.upper !== 'number' ||
    !Number.isFinite(rec.upper) ||
    rec.upper < rec.lower ||
    !isUnitNum(rec.coverageTarget)
  ) {
    return null;
  }
  return { lower: rec.lower, upper: rec.upper, coverageTarget: rec.coverageTarget };
}

function parseInput(body: Record<string, unknown>): EpistemicCertificateInput | null {
  if (typeof body.domain !== 'string' || !SAFE_ID_RE.test(body.domain)) return null;
  if (!isUnitNum(body.rawConfidence)) return null;
  if (
    typeof body.causalTier !== 'string' ||
    !TIERS.has(body.causalTier as CausalIdentificationTier)
  ) {
    return null;
  }
  if (
    !Array.isArray(body.evidenceSpanIds) ||
    body.evidenceSpanIds.length > 24 ||
    !body.evidenceSpanIds.every((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id))
  ) {
    return null;
  }
  const historicalPredictions = parseHistory(body.historicalPredictions);
  if (!historicalPredictions) return null;
  let conformalBand: ConformalCoverageBand | undefined;
  if (body.conformalBand !== undefined) {
    const parsedBand = parseBand(body.conformalBand);
    if (!parsedBand) return null;
    conformalBand = parsedBand;
  }
  return {
    domain: body.domain,
    rawConfidence: body.rawConfidence,
    causalTier: body.causalTier as CausalIdentificationTier,
    evidenceSpanIds: body.evidenceSpanIds,
    historicalPredictions,
    ...(conformalBand ? { conformalBand } : {}),
  };
}

export async function handleBeyond2030CertificateRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('BEYOND2030_EPISTEMIC_CERTIFICATES')) return false;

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
    sendJson(res, 400, { error: 'Invalid epistemic certificate payload' });
    return true;
  }

  sendJson(res, 200, { success: true, certificate: issueEpistemicCertificate(input) });
  return true;
}
