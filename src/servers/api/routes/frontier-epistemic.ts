/**
 * Beyond-Frontier 2027 Epistemic Anti-Sycophancy, Alliance Repair & Eval Flywheel Routes:
 * - POST /api/vibe/epistemic-check   — LaBToM stance + BASIL sycophancy guard
 * - POST /api/vibe/alliance-repair   — relational micro-rupture detection & repair
 * - POST /api/vibe/eval-flywheel     — stratified production eval sampling & rubric deploy gate
 *
 * Mounted inside `handleVibeRoutes` AFTER verified user auth (`getUserId`).
 * Bounded via `parseJsonBodySafe` and flag-gated behind `FRONTIER_EPISTEMIC_REPAIR`.
 *
 * @module servers/api/routes/frontier-epistemic
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
  type AllianceTurnSignal,
  type EpistemicCheckInput,
} from '../../../services/epistemic-repair/index.js';
import {
  decideTurnSampling,
  getProductionEvalFlywheel,
  type RubricScoreInput,
  type TurnSamplingCandidate,
} from '../../../services/evalops/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseEpistemicInput(body: Record<string, unknown>): EpistemicCheckInput | null {
  if (
    !isFiniteNum(body.claimConfidence) ||
    !isFiniteNum(body.supportingEvidenceCount) ||
    !isFiniteNum(body.counterEvidenceCount) ||
    !isFiniteNum(body.stakes) ||
    !isFiniteNum(body.domainRegretRate) ||
    !isFiniteNum(body.candidateAgreement) ||
    !isFiniteNum(body.candidateFalsification)
  ) {
    return null;
  }
  if (
    body.domainLabel !== undefined &&
    (typeof body.domainLabel !== 'string' || body.domainLabel.length > 64)
  ) {
    return null;
  }
  return {
    claimConfidence: body.claimConfidence,
    supportingEvidenceCount: body.supportingEvidenceCount,
    counterEvidenceCount: body.counterEvidenceCount,
    stakes: body.stakes,
    domainRegretRate: body.domainRegretRate,
    candidateAgreement: body.candidateAgreement,
    candidateFalsification: body.candidateFalsification,
    domainLabel: body.domainLabel,
  };
}

function parseAllianceInput(body: Record<string, unknown>): AllianceTurnSignal | null {
  if (
    !isFiniteNum(body.replyLengthRatio) ||
    !isFiniteNum(body.recentBargeIns) ||
    !isFiniteNum(body.curtPolitenessScore) ||
    !isFiniteNum(body.ignoredSuggestions) ||
    !isFiniteNum(body.warmthDelta)
  ) {
    return null;
  }
  return {
    replyLengthRatio: body.replyLengthRatio,
    recentBargeIns: body.recentBargeIns,
    curtPolitenessScore: body.curtPolitenessScore,
    ignoredSuggestions: body.ignoredSuggestions,
    warmthDelta: body.warmthDelta,
  };
}

function parseSamplingCandidate(v: unknown): TurnSamplingCandidate | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const obj = v as Record<string, unknown>;
  if (typeof obj.turnId !== 'string' || !isFiniteNum(obj.g2gMs)) return null;
  return {
    turnId: obj.turnId,
    g2gMs: obj.g2gMs,
    ...(typeof obj.hadToolError === 'boolean' ? { hadToolError: obj.hadToolError } : {}),
    ...(isFiniteNum(obj.audioMos) ? { audioMos: obj.audioMos } : {}),
    ...(isFiniteNum(obj.baseSampleRate) ? { baseSampleRate: obj.baseSampleRate } : {}),
  };
}

function parseRubricScore(v: unknown): RubricScoreInput | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const obj = v as Record<string, unknown>;
  if (
    typeof obj.turnId !== 'string' ||
    !isFiniteNum(obj.grounding) ||
    !isFiniteNum(obj.empathy) ||
    !isFiniteNum(obj.voiceNaturalness) ||
    !isFiniteNum(obj.policyAdherence)
  ) {
    return null;
  }
  return {
    turnId: obj.turnId,
    grounding: obj.grounding,
    empathy: obj.empathy,
    voiceNaturalness: obj.voiceNaturalness,
    policyAdherence: obj.policyAdherence,
    ...(typeof obj.sampledReason === 'string' ? { sampledReason: obj.sampledReason } : {}),
  };
}

function handleEvalFlywheel(res: ServerResponse, body: Record<string, unknown>): true {
  const flywheel = getProductionEvalFlywheel();
  let sampling: ReturnType<typeof decideTurnSampling> | undefined;
  if (body.candidate !== undefined) {
    const candidate = parseSamplingCandidate(body.candidate);
    if (!candidate) {
      sendJson(res, 400, { error: 'Invalid sampling candidate payload' });
      return true;
    }
    sampling = decideTurnSampling(candidate);
  }
  let recorded: ReturnType<typeof flywheel.recordRubricScore> | undefined;
  if (body.rubric !== undefined) {
    const rubric = parseRubricScore(body.rubric);
    if (!rubric) {
      sendJson(res, 400, { error: 'Invalid rubric score payload' });
      return true;
    }
    recorded = flywheel.recordRubricScore(rubric);
  }
  const minSamples = isFiniteNum(body.minSamples)
    ? Math.max(1, Math.floor(body.minSamples))
    : undefined;
  const gate = flywheel.evaluateDeployGate(minSamples);
  sendJson(res, 200, {
    success: true,
    ...(sampling ? { sampling } : {}),
    ...(recorded ? { recorded } : {}),
    gate,
  });
  return true;
}

export async function handleFrontierEpistemicRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const isEpistemic = pathname === '/api/vibe/epistemic-check';
  const isRepair = pathname === '/api/vibe/alliance-repair';
  const isFlywheel = pathname === '/api/vibe/eval-flywheel';
  if (!isEpistemic && !isRepair && !isFlywheel) return false;
  if (!flagOn('FRONTIER_EPISTEMIC_REPAIR')) return false;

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

  if (isFlywheel) {
    return handleEvalFlywheel(res, body);
  }

  if (isEpistemic) {
    const input = parseEpistemicInput(body);
    if (!input) {
      sendJson(res, 400, { error: 'Invalid epistemic check payload' });
      return true;
    }
    sendJson(res, 200, { success: true, assessment: evaluateEpistemicAntiSycophancy(input) });
    return true;
  }

  const signal = parseAllianceInput(body);
  if (!signal) {
    sendJson(res, 400, { error: 'Invalid alliance repair payload' });
    return true;
  }
  sendJson(res, 200, { success: true, repair: assessAllianceRupture(signal) });
  return true;
}
