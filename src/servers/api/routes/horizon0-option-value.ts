/**
 * Horizon-Zero H4 API Route (mounted synchronously in `plaid.ts`):
 * - POST /plaid/horizon0/option-value
 *
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_OPTION_VALUE` (default `off`).
 * @module servers/api/routes/horizon0-option-value
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateOptionValueDecision,
  type OptionValueInput,
} from '../../../services/horizon-zero/option-value-simulator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/plaid/horizon0/option-value';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseInput(body: Record<string, unknown>): OptionValueInput | null {
  if (
    !isNum(body.expectedCommitValue) ||
    Math.abs(body.expectedCommitValue) > 100 ||
    !isNum(body.uncertaintyStd) ||
    body.uncertaintyStd < 0 ||
    body.uncertaintyStd > 50 ||
    !isNum(body.reversalCost) ||
    body.reversalCost < 0 ||
    body.reversalCost > 100 ||
    !isNum(body.delayOpportunityCost) ||
    body.delayOpportunityCost < 0 ||
    body.delayOpportunityCost > 50 ||
    !isNum(body.infoReductionFraction) ||
    body.infoReductionFraction < 0 ||
    body.infoReductionFraction > 1
  ) {
    return null;
  }
  if (
    body.discountFactor !== undefined &&
    (!isNum(body.discountFactor) || body.discountFactor < 0.5 || body.discountFactor > 1)
  ) {
    return null;
  }
  return {
    expectedCommitValue: body.expectedCommitValue,
    uncertaintyStd: body.uncertaintyStd,
    reversalCost: body.reversalCost,
    delayOpportunityCost: body.delayOpportunityCost,
    infoReductionFraction: body.infoReductionFraction,
    ...(body.discountFactor !== undefined ? { discountFactor: body.discountFactor } : {}),
  };
}

export async function handleHorizon0OptionValueRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_OPTION_VALUE')) return false;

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
    sendJson(res, 400, { error: 'Invalid option-value payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: evaluateOptionValueDecision(input) });
  return true;
}
