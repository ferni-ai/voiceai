/**
 * Frontier 2027 Personal Structural Causal Model Route:
 * - POST /api/ambient-mode/scm/analyze — fits personal SCM, ranks causal drivers,
 *   and simulates Pearl do-calculus counterfactual interventions.
 *
 * Mounted inside `handleAmbientModeRoutes` AFTER Firebase user authentication.
 * Uses shared `parseJsonBodySafe` (413/400 bounded) and is flag-gated behind
 * `FRONTIER_PERSONAL_SCM` (byte-identical off behavior when flag is off).
 *
 * @module servers/api/routes/frontier-scm
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  fitPersonalSCM,
  identifyTopDrivers,
  simulateCounterfactual,
  type CausalGraphSpec,
  type DailyObservation,
} from '../../../services/personal-scm/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { handlePostFrontierSynthesisRoutes } from './post-frontier-synthesis.js';

const MAX_VARIABLES = 16;
const MAX_OBSERVATIONS = 365;
const SAFE_VAR_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

function isSafeVarName(v: unknown): v is string {
  return typeof v === 'string' && SAFE_VAR_RE.test(v) && !FORBIDDEN_KEYS.has(v);
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumberRecord(val: unknown): val is Record<string, number> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
  return Object.values(val as Record<string, unknown>).every(
    (n) => typeof n === 'number' && Number.isFinite(n)
  );
}

function parseGraphSpec(raw: unknown): CausalGraphSpec | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    !Array.isArray(rec.variables) ||
    rec.variables.length === 0 ||
    rec.variables.length > MAX_VARIABLES ||
    !rec.variables.every(isSafeVarName)
  ) {
    return null;
  }
  const parentsRaw = rec.parents;
  if (typeof parentsRaw !== 'object' || parentsRaw === null || Array.isArray(parentsRaw)) {
    return null;
  }
  const parents: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  for (const [k, v] of Object.entries(parentsRaw as Record<string, unknown>)) {
    if (!isSafeVarName(k) || !Array.isArray(v) || !v.every(isSafeVarName)) return null;
    parents[k] = v;
  }
  return { variables: rec.variables, parents };
}

export async function handleFrontierScmRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/ambient-mode/scm/post-frontier/avoidance-voids')
    return handlePostFrontierSynthesisRoutes(req, res, pathname);
  if (pathname !== '/api/ambient-mode/scm/analyze') return false;
  if (!flagOn('FRONTIER_PERSONAL_SCM')) return false;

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

  const spec = parseGraphSpec(body.graph);
  if (
    !spec ||
    !Array.isArray(body.observations) ||
    body.observations.length === 0 ||
    body.observations.length > MAX_OBSERVATIONS ||
    !body.observations.every(isFiniteNumberRecord)
  ) {
    sendJson(res, 400, { error: 'Invalid causal graph or observations payload' });
    return true;
  }

  const scm = fitPersonalSCM(spec, body.observations as DailyObservation[]);
  const targetVariable =
    typeof body.targetVariable === 'string'
      ? body.targetVariable
      : spec.variables[spec.variables.length - 1]!;
  const topDrivers = identifyTopDrivers(scm, targetVariable);

  const counterfactual =
    isFiniteNumberRecord(body.observedDay) && isFiniteNumberRecord(body.interventions)
      ? simulateCounterfactual(scm, body.observedDay, body.interventions)
      : undefined;

  sendJson(res, 200, {
    success: true,
    scm,
    topDrivers,
    ...(counterfactual ? { counterfactual } : {}),
  });
  return true;
}
