/**
 * Frontier Closed-Loop Behavioral Outcome Attribution Route:
 * - POST /api/insights/outcome-attribution
 *
 * Mounted inside `handlePredictiveInsightsRequest` AFTER `requireAuth`.
 * Uses bounded `parseJsonBodySafe` (413/400 protection).
 *
 * @module api/frontier-outcome-attributor
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  attributeBehavioralOutcomes,
  type InterventionOutcomeRecord,
} from '../observability/outcome-ledger-attributor.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const MAX_RECORDS = 500;
const VALID_CHANNELS = new Set<InterventionOutcomeRecord['channel']>([
  'voice_checkin',
  'proactive_memory',
  'sms_nudge',
  'briefing',
]);
const VALID_OUTCOMES = new Set<InterventionOutcomeRecord['outcome']>([
  'completed',
  'partial',
  'missed',
  'declined',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseSingleRecord(raw: unknown): InterventionOutcomeRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.interventionId !== 'string' ||
    rec.interventionId.length === 0 ||
    typeof rec.channel !== 'string' ||
    !VALID_CHANNELS.has(rec.channel as InterventionOutcomeRecord['channel']) ||
    typeof rec.outcome !== 'string' ||
    !VALID_OUTCOMES.has(rec.outcome as InterventionOutcomeRecord['outcome'])
  ) {
    return null;
  }
  const out: InterventionOutcomeRecord = {
    interventionId: rec.interventionId,
    channel: rec.channel as InterventionOutcomeRecord['channel'],
    outcome: rec.outcome as InterventionOutcomeRecord['outcome'],
  };
  if (isFiniteNum(rec.helpfulnessScore)) out.helpfulnessScore = rec.helpfulnessScore;
  if (isFiniteNum(rec.hoursToOutcome)) out.hoursToOutcome = rec.hoursToOutcome;
  return out;
}

function parseRecords(raw: unknown): InterventionOutcomeRecord[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_RECORDS) return null;
  const out: InterventionOutcomeRecord[] = [];
  for (const item of raw) {
    const parsed = parseSingleRecord(item);
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

export async function handleOutcomeAttributionRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const body = parsed as Record<string, unknown>;
  const policyId = typeof body.policyId === 'string' ? body.policyId.trim() : '';
  const records = parseRecords(body.records);

  if (
    policyId.length === 0 ||
    records === null ||
    !isFiniteNum(body.baselineCompletionRate) ||
    body.baselineCompletionRate < 0 ||
    body.baselineCompletionRate > 1
  ) {
    sendJson(res, 400, {
      error: 'Expected policyId, records[] (max 500), and baselineCompletionRate in [0, 1]',
    });
    return;
  }

  const report = attributeBehavioralOutcomes({
    policyId,
    records,
    baselineCompletionRate: body.baselineCompletionRate,
    ...(typeof body.minSampleSize === 'number' && Number.isInteger(body.minSampleSize)
      ? { minSampleSize: body.minSampleSize }
      : {}),
    ...(isFiniteNum(body.maxRegretRate) ? { maxRegretRate: body.maxRegretRate } : {}),
    ...(isFiniteNum(body.targetUplift) ? { targetUplift: body.targetUplift } : {}),
  });

  sendJson(res, 200, { success: true, report });
}
