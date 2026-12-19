/**
 * Frontier 2027 Sleep-Time Consolidation & Surprise Gate Routes:
 * - POST /api/twin/surprise-gate — score episodic surprise (KL + prediction error)
 * - POST /api/twin/sleep-consolidation — offline replay & Personal Playbook distillation
 *
 * Authenticated via `requireAuth` and flag-gated behind `FRONTIER_SLEEP_PLAYBOOKS`
 * (byte-identical off behavior when flag is off).
 *
 * @module servers/api/routes/frontier-sleep
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import {
  evaluateSurpriseGate,
  runSleepTimeConsolidation,
  type BeliefExpectation,
  type ConsolidationEpisode,
  type SurpriseObservation,
} from '../../../services/sleep-consolidation/index.js';
import { handleBeyond2030CircadianRoutes } from './beyond2030-circadian.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isRecordOfNumbers(val: unknown): val is Record<string, number> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
  return Object.values(val as Record<string, unknown>).every(
    (v) => typeof v === 'number' && Number.isFinite(v)
  );
}

export async function handleFrontierSleepRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/twin/circadian-oscillator')
    return handleBeyond2030CircadianRoutes(req, res, pathname);
  if (pathname !== '/api/twin/surprise-gate' && pathname !== '/api/twin/sleep-consolidation') {
    return false;
  }
  if (!flagOn('FRONTIER_SLEEP_PLAYBOOKS')) return false;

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
  const body = parsed as Record<string, unknown>;

  const priorRaw = body.prior as Record<string, unknown> | undefined;
  if (!priorRaw || !isRecordOfNumbers(priorRaw.expectedDist)) {
    sendJson(res, 400, { error: 'Invalid prior expectation' });
    return true;
  }
  const prior: BeliefExpectation = {
    expectedDist: priorRaw.expectedDist,
    ...(typeof priorRaw.expectedMean === 'number' ? { expectedMean: priorRaw.expectedMean } : {}),
    ...(typeof priorRaw.expectedStd === 'number' ? { expectedStd: priorRaw.expectedStd } : {}),
  };

  if (pathname === '/api/twin/surprise-gate') {
    const obsRaw = body.observation as Record<string, unknown> | undefined;
    if (!obsRaw || !isRecordOfNumbers(obsRaw.observedDist)) {
      sendJson(res, 400, { error: 'Invalid observation payload' });
      return true;
    }
    const obs: SurpriseObservation = {
      observedDist: obsRaw.observedDist,
      ...(typeof obsRaw.observedValue === 'number' ? { observedValue: obsRaw.observedValue } : {}),
      ...(typeof obsRaw.explicitImportance === 'number'
        ? { explicitImportance: obsRaw.explicitImportance }
        : {}),
    };
    sendJson(res, 200, { success: true, decision: evaluateSurpriseGate(prior, obs) });
    return true;
  }

  if (!Array.isArray(body.episodes)) {
    sendJson(res, 400, { error: 'Missing episodes array' });
    return true;
  }
  const minSupport =
    typeof body.minPlaybookSupport === 'number' ? body.minPlaybookSupport : undefined;
  const result = runSleepTimeConsolidation(body.episodes as ConsolidationEpisode[], prior, {
    ...(minSupport !== undefined ? { minPlaybookSupport: minSupport } : {}),
  });
  sendJson(res, 200, { success: true, result });
  return true;
}
