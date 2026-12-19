/**
 * Beyond-Frontier 2027 MCCL Memory Policy & Human-Agency Route:
 * - POST /api/bth/:userId/mccl-agency
 *
 * Mounted inside `handleBTHIntelligenceRoutes` AFTER Firebase auth & subject
 * ownership verification (`auth.userId === userId || auth.isAdmin`).
 * Flag-gated behind `FRONTIER_MCCL_AGENCY` (byte-identical off behavior).
 *
 * @module servers/api/routes/frontier-mccl
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { handleBeyond2030FciRoutes } from './beyond2030-fci.js';
import {
  MEMORY_CHANNELS,
  evaluateHumanAgency,
  optimizeMemoryPolicy,
  type HumanAgencyReport,
  type HumanAgencySignals,
  type MemoryPolicyUpdateInput,
  type MemoryPolicyUpdateResult,
  type MemoryPolicyWeights,
  type MemoryTurnOutcome,
  type VerbatimNeedleCandidate,
} from '../../../services/mccl-agency/index.js';

const MAX_OUTCOMES = 64;
const MAX_NEEDLES = 32;
const MAX_TEXT_LEN = 500;
const CHANNEL_SET = new Set<string>(MEMORY_CHANNELS);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function asRecord(val: unknown): Record<string, unknown> | null {
  if (val === null || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function isFiniteNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isChannel(val: unknown): val is MemoryTurnOutcome['channel'] {
  return typeof val === 'string' && CHANNEL_SET.has(val);
}

function parsePriorWeights(raw: unknown): Partial<MemoryPolicyWeights> | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const out: Partial<MemoryPolicyWeights> = {};
  for (const ch of MEMORY_CHANNELS) {
    if (!Object.hasOwn(rec, ch)) continue;
    const val = rec[ch];
    if (!isFiniteNum(val) || val < 0) return null;
    out[ch] = val;
  }
  return out;
}

function parseOutcomes(raw: unknown): MemoryTurnOutcome[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_OUTCOMES) return null;
  const out: MemoryTurnOutcome[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec || !isChannel(rec.channel)) return null;
    if (
      !isFiniteNum(rec.uplift24h) ||
      !isFiniteNum(rec.uplift72h) ||
      !isFiniteNum(rec.bargeInPenalty) ||
      !isFiniteNum(rec.distractionPenalty)
    ) {
      return null;
    }
    if (rec.surpriseScore !== undefined && !isFiniteNum(rec.surpriseScore)) return null;
    out.push({
      channel: rec.channel,
      uplift24h: rec.uplift24h,
      uplift72h: rec.uplift72h,
      bargeInPenalty: rec.bargeInPenalty,
      distractionPenalty: rec.distractionPenalty,
      ...(rec.surpriseScore !== undefined ? { surpriseScore: rec.surpriseScore } : {}),
    });
  }
  return out;
}

function isBoundedString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

function parseSingleNeedle(item: unknown): VerbatimNeedleCandidate | null {
  const rec = asRecord(item);
  if (!rec) return null;
  if (
    !isBoundedString(rec.id, 120) ||
    !isBoundedString(rec.snippet, MAX_TEXT_LEN) ||
    !isBoundedString(rec.domain, 80)
  ) {
    return null;
  }
  if (
    !isFiniteNum(rec.semanticMatch) ||
    !isFiniteNum(rec.exactQuoteSalience) ||
    !isFiniteNum(rec.ageDays)
  ) {
    return null;
  }
  return {
    id: rec.id.trim(),
    snippet: rec.snippet.trim(),
    domain: rec.domain.trim(),
    semanticMatch: rec.semanticMatch,
    exactQuoteSalience: rec.exactQuoteSalience,
    ageDays: rec.ageDays,
  };
}

function parseNeedles(raw: unknown): VerbatimNeedleCandidate[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_NEEDLES) return null;
  const out: VerbatimNeedleCandidate[] = [];
  for (const item of raw) {
    const parsed = parseSingleNeedle(item);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

function parseOptionalNumber(val: unknown): { ok: true; value?: number } | { ok: false } {
  if (val === undefined) return { ok: true };
  if (!isFiniteNum(val)) return { ok: false };
  return { ok: true, value: val };
}

function parsePolicyInput(raw: unknown): MemoryPolicyUpdateInput | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const outcomes = parseOutcomes(rec.outcomes);
  if (!outcomes) return null;

  const priorWeights = rec.priorWeights !== undefined ? parsePriorWeights(rec.priorWeights) : null;
  if (rec.priorWeights !== undefined && !priorWeights) return null;

  const verbatimCandidates =
    rec.verbatimCandidates !== undefined ? parseNeedles(rec.verbatimCandidates) : null;
  if (rec.verbatimCandidates !== undefined && !verbatimCandidates) return null;

  const lr = parseOptionalNumber(rec.learningRate);
  const spike = parseOptionalNumber(rec.surpriseSpike);
  const topK = parseOptionalNumber(rec.topKNeedles);
  if (!lr.ok || !spike.ok || !topK.ok) return null;

  return {
    outcomes,
    ...(priorWeights ? { priorWeights } : {}),
    ...(verbatimCandidates ? { verbatimCandidates } : {}),
    ...(lr.value !== undefined ? { learningRate: lr.value } : {}),
    ...(spike.value !== undefined ? { surpriseSpike: spike.value } : {}),
    ...(topK.value !== undefined ? { topKNeedles: topK.value } : {}),
  };
}

function parseAgencySignals(raw: unknown): HumanAgencySignals | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  if (
    !isFiniteNum(rec.independentDecisionsCount) ||
    !isFiniteNum(rec.realWorldFollowThroughRate) ||
    !isFiniteNum(rec.calmEnergyScore) ||
    !isFiniteNum(rec.humanConnectionRatio) ||
    !isFiniteNum(rec.reassuranceLoopCount) ||
    !isFiniteNum(rec.unsolicitedCheckInDependency)
  ) {
    return null;
  }
  if (rec.windowDays !== undefined && !isFiniteNum(rec.windowDays)) return null;
  if (rec.safetyHold !== undefined && typeof rec.safetyHold !== 'boolean') return null;
  return {
    independentDecisionsCount: rec.independentDecisionsCount,
    realWorldFollowThroughRate: rec.realWorldFollowThroughRate,
    calmEnergyScore: rec.calmEnergyScore,
    humanConnectionRatio: rec.humanConnectionRatio,
    reassuranceLoopCount: rec.reassuranceLoopCount,
    unsolicitedCheckInDependency: rec.unsolicitedCheckInDependency,
    ...(rec.windowDays !== undefined ? { windowDays: rec.windowDays } : {}),
    ...(rec.safetyHold !== undefined ? { safetyHold: rec.safetyHold } : {}),
  };
}

/**
 * Handles `POST /api/bth/:userId/mccl-agency` behind `FRONTIER_MCCL_AGENCY`.
 */
export async function handleFrontierMcclRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string
): Promise<boolean> {
  if (subPath === 'fci-confounder') return handleBeyond2030FciRoutes(req, res, subPath);
  if (req.method !== 'POST' || subPath !== 'mccl-agency') {
    return false;
  }
  if (!flagOn('FRONTIER_MCCL_AGENCY')) {
    return false;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) {
      sendJson(res, 400, { error: 'Invalid JSON body' });
    }
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (body.policy === undefined && body.agency === undefined) {
    sendJson(res, 400, { error: 'Provide at least one of policy or agency payload' });
    return true;
  }

  let policyResult: MemoryPolicyUpdateResult | undefined;
  if (body.policy !== undefined) {
    const policyInput = parsePolicyInput(body.policy);
    if (!policyInput) {
      sendJson(res, 400, { error: 'Invalid policy payload' });
      return true;
    }
    policyResult = optimizeMemoryPolicy(policyInput);
  }

  let agencyReport: HumanAgencyReport | undefined;
  if (body.agency !== undefined) {
    const agencySignals = parseAgencySignals(body.agency);
    if (!agencySignals) {
      sendJson(res, 400, { error: 'Invalid agency payload' });
      return true;
    }
    agencyReport = evaluateHumanAgency(agencySignals);
  }

  sendJson(res, 200, {
    success: true,
    ...(policyResult ? { policy: policyResult } : {}),
    ...(agencyReport ? { agency: agencyReport } : {}),
  });
  return true;
}
