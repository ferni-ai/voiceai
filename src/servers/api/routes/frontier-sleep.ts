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
import {
  evaluateSurpriseGate,
  runSleepTimeConsolidation,
  type BeliefExpectation,
  type ConsolidationEpisode,
  type SurpriseObservation,
} from '../../../services/sleep-consolidation/index.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
        );
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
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

  const body = await readJsonBody(req);
  if (!body) {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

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
