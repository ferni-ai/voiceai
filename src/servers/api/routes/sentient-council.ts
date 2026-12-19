/**
 * Sentient Mind S3 API Route (mounted in `vibe.ts` after Firebase auth):
 * - POST /api/vibe/sentient/deliberate — runs multi-perspective test-time
 *   Decision Council deliberation and returns ranked options + rollback plan.
 *
 * Gated behind `SENTIENT_DECISION_COUNCIL` (default `off`, byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-council
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  runDecisionCouncil,
  type CouncilOptionInput,
  type DecisionCouncilInput,
} from '../../../services/sentient-mind/decision-council.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const DELIBERATE_PATH = '/api/vibe/sentient/deliberate';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseOption(raw: unknown): CouncilOptionInput | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id.trim()) return null;
  if (typeof o.label !== 'string' || !o.label.trim()) return null;
  if (!isFiniteNum(o.expectedUpside) || !isFiniteNum(o.downsideRisk)) return null;
  if (typeof o.reversible !== 'boolean') return null;
  if (typeof o.rollbackStep !== 'string' || !o.rollbackStep.trim()) return null;
  if (!Array.isArray(o.executionSteps) || o.executionSteps.some((s) => typeof s !== 'string')) {
    return null;
  }
  return {
    id: o.id,
    label: o.label,
    expectedUpside: o.expectedUpside,
    downsideRisk: o.downsideRisk,
    reversible: o.reversible,
    rollbackStep: o.rollbackStep,
    executionSteps: o.executionSteps as string[],
  };
}

function parseCouncilInput(body: Record<string, unknown>): DecisionCouncilInput | null {
  if (typeof body.topic !== 'string' || !body.topic.trim() || body.topic.length > 200) return null;
  if (typeof body.domain !== 'string' || !body.domain.trim() || body.domain.length > 64) {
    return null;
  }
  if (
    !isFiniteNum(body.claimConfidence) ||
    !isFiniteNum(body.supportingEvidenceCount) ||
    !isFiniteNum(body.counterEvidenceCount) ||
    !isFiniteNum(body.stakes) ||
    !isFiniteNum(body.domainRegretRate)
  ) {
    return null;
  }
  if (body.horizonDays !== 30 && body.horizonDays !== 90 && body.horizonDays !== 365) return null;
  if (!Array.isArray(body.options) || body.options.length === 0 || body.options.length > 6) {
    return null;
  }
  const options: CouncilOptionInput[] = [];
  for (const item of body.options) {
    const parsed = parseOption(item);
    if (!parsed) return null;
    options.push(parsed);
  }
  if (body.safetyHold !== undefined && typeof body.safetyHold !== 'boolean') return null;

  return {
    topic: body.topic,
    domain: body.domain,
    claimConfidence: body.claimConfidence,
    supportingEvidenceCount: body.supportingEvidenceCount,
    counterEvidenceCount: body.counterEvidenceCount,
    stakes: body.stakes,
    domainRegretRate: body.domainRegretRate,
    horizonDays: body.horizonDays,
    options,
    ...(body.safetyHold !== undefined ? { safetyHold: body.safetyHold } : {}),
  };
}

export async function handleSentientCouncilRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string
): Promise<boolean> {
  if (pathname !== DELIBERATE_PATH) return false;
  if (!flagOn('SENTIENT_DECISION_COUNCIL')) return false;
  if (!userId) {
    sendJson(res, 401, { error: 'Authentication required' });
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

  const rec = parsed as Record<string, unknown>;
  if (rec.userId !== undefined && rec.userId !== userId) {
    sendJson(res, 403, { error: 'Forbidden: userId mismatch' });
    return true;
  }

  const input = parseCouncilInput(rec);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid decision council payload' });
    return true;
  }

  const deliberation = await runDecisionCouncil(userId, input);
  sendJson(res, 200, { success: true, deliberation });
  return true;
}
