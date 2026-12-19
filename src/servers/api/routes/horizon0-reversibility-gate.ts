/**
 * Horizon-Zero H6 API Route (mounted synchronously in `gmail-send.ts`):
 * - POST /auth/horizon0/reversibility-gate
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_REVERSIBILITY_GATE` (default `off`).
 * @module servers/api/routes/horizon0-reversibility-gate
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateReversibilityActionGate,
  type GateActionClass,
  type ReversibilityGateInput,
} from '../../../services/horizon-zero/reversibility-action-gate.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/auth/horizon0/reversibility-gate';
const ACTION_CLASSES = new Set<GateActionClass>([
  'internal_note',
  'reminder_schedule',
  'calendar_move',
  'outbound_message',
  'financial_transfer',
  'account_delete',
]);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isUnit = (v: unknown): v is number => isNum(v) && v >= 0 && v <= 1;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseInput(body: Record<string, unknown>): ReversibilityGateInput | null {
  if (
    typeof body.actionClass !== 'string' ||
    !ACTION_CLASSES.has(body.actionClass as GateActionClass) ||
    typeof body.hasCompensatingUndo !== 'boolean' ||
    !isNum(body.externalRecipientsCount) ||
    !Number.isInteger(body.externalRecipientsCount) ||
    body.externalRecipientsCount < 0 ||
    body.externalRecipientsCount > 1000 ||
    !isNum(body.financialExposureUsd) ||
    body.financialExposureUsd < 0 ||
    body.financialExposureUsd > 1_000_000 ||
    !isUnit(body.socialStakes01) ||
    !isUnit(body.intentConfidence01) ||
    !isUnit(body.historicalActionBrier) ||
    !isUnit(body.worstCaseMisreadingRisk01)
  ) {
    return null;
  }
  return {
    actionClass: body.actionClass as GateActionClass,
    hasCompensatingUndo: body.hasCompensatingUndo,
    externalRecipientsCount: body.externalRecipientsCount,
    financialExposureUsd: body.financialExposureUsd,
    socialStakes01: body.socialStakes01,
    intentConfidence01: body.intentConfidence01,
    historicalActionBrier: body.historicalActionBrier,
    worstCaseMisreadingRisk01: body.worstCaseMisreadingRisk01,
  };
}

export async function handleHorizon0ReversibilityGateRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_REVERSIBILITY_GATE')) return false;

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
    sendJson(res, 400, { error: 'Invalid reversibility action-gate payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: evaluateReversibilityActionGate(input) });
  return true;
}
