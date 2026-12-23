/**
 * Beyond-Frontier 2027 Multi-Domain Life Pareto Frontier Route:
 * - POST /api/ambient-mode/life-pareto — solves cross-domain sheaf collisions via
 *   personal SCM counterfactuals and returns the Pareto frontier + tomorrow brief.
 *
 * Mounted inside `handleAmbientModeRoutes` AFTER Firebase user authentication.
 * Bounded via `parseJsonBodySafe` (`!res.headersSent` -> 400), strict safe-key
 * validation, and flag-gated behind `FRONTIER_PARETO_PRECOMPILER`.
 *
 * @module servers/api/routes/frontier-pareto
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import type {
  DomainStalk,
  SheafConstraintEdge,
} from '../../../services/frontier-ontology/index.js';
import {
  solveLifeParetoFrontier,
  type LeverInterventionCandidate,
  type LifeParetoInput,
} from '../../../services/life-pareto/index.js';
import { saveNightlyBeyondInputs } from '../../../services/cognitive-loop/index.js';
import type { CausalGraphSpec, DailyObservation } from '../../../services/personal-scm/index.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const MAX_VARIABLES = 16;
const MAX_OBSERVATIONS = 365;
const MAX_ITEMS = 16;
const MAX_VEC_DIM = 16;
const SAFE_VAR_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isSafeKey(v: unknown): v is string {
  return typeof v === 'string' && SAFE_VAR_RE.test(v) && !FORBIDDEN_KEYS.has(v);
}

function parseNumRecord(raw: unknown): Record<string, number> | null {
  if (!isPlainObject(raw)) return null;
  const out: Record<string, number> = Object.create(null) as Record<string, number>;
  const entries = Object.entries(raw);
  if (entries.length > MAX_VARIABLES) return null;
  for (const [k, v] of entries) {
    if (!isSafeKey(k) || !isFiniteNum(v)) return null;
    out[k] = v;
  }
  return out;
}

function parseGraphSpec(raw: unknown): CausalGraphSpec | null {
  if (!isPlainObject(raw)) return null;
  if (
    !Array.isArray(raw.variables) ||
    raw.variables.length === 0 ||
    raw.variables.length > MAX_VARIABLES ||
    !raw.variables.every(isSafeKey)
  ) {
    return null;
  }
  if (!isPlainObject(raw.parents)) return null;
  const parents: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  for (const [k, v] of Object.entries(raw.parents)) {
    if (!isSafeKey(k) || !Array.isArray(v) || v.length > MAX_VARIABLES || !v.every(isSafeKey)) {
      return null;
    }
    parents[k] = v;
  }
  return { variables: raw.variables, parents };
}

function parseStalks(raw: unknown): DomainStalk[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return null;
  const out: DomainStalk[] = [];
  for (const item of raw) {
    if (!isPlainObject(item) || !isSafeKey(item.domain)) return null;
    if (
      !Array.isArray(item.state) ||
      item.state.length === 0 ||
      item.state.length > MAX_VEC_DIM ||
      !item.state.every(isFiniteNum)
    ) {
      return null;
    }
    const flex =
      Array.isArray(item.flexibility) &&
      item.flexibility.length === item.state.length &&
      item.flexibility.every(isFiniteNum)
        ? item.flexibility
        : undefined;
    out.push({ domain: item.domain, state: item.state, ...(flex ? { flexibility: flex } : {}) });
  }
  return out;
}

function parseEdges(raw: unknown): SheafConstraintEdge[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  const out: SheafConstraintEdge[] = [];
  for (const item of raw) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      typeof item.label !== 'string' ||
      !isSafeKey(item.sourceDomain) ||
      !isSafeKey(item.targetDomain) ||
      !Array.isArray(item.sourceMap) ||
      !Array.isArray(item.targetMap) ||
      !Array.isArray(item.offset) ||
      item.offset.length > MAX_VEC_DIM ||
      !item.offset.every(isFiniteNum)
    ) {
      return null;
    }
    const validMat = (m: unknown[]): m is number[][] =>
      m.length > 0 &&
      m.length <= MAX_VEC_DIM &&
      m.every(
        (r) => Array.isArray(r) && r.length > 0 && r.length <= MAX_VEC_DIM && r.every(isFiniteNum)
      );
    if (!validMat(item.sourceMap) || !validMat(item.targetMap)) return null;
    const mode: 'equality' | 'upper_bound' = item.mode === 'equality' ? 'equality' : 'upper_bound';
    out.push({
      id: item.id.slice(0, 64),
      label: item.label.slice(0, 120),
      sourceDomain: item.sourceDomain,
      targetDomain: item.targetDomain,
      sourceMap: item.sourceMap,
      targetMap: item.targetMap,
      offset: item.offset,
      mode,
    });
  }
  return out;
}

function parseCandidates(raw: unknown): LeverInterventionCandidate[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return null;
  const out: LeverInterventionCandidate[] = [];
  for (const item of raw) {
    if (
      !isPlainObject(item) ||
      typeof item.id !== 'string' ||
      typeof item.label !== 'string' ||
      !isFiniteNum(item.disruptionCost)
    ) {
      return null;
    }
    const interventions = parseNumRecord(item.interventions);
    if (!interventions) return null;
    const updatedStalks =
      item.updatedStalks !== undefined ? parseStalks(item.updatedStalks) : undefined;
    if (item.updatedStalks !== undefined && !updatedStalks) return null;
    out.push({
      id: item.id.slice(0, 64),
      label: item.label.slice(0, 140),
      interventions,
      disruptionCost: item.disruptionCost,
      ...(updatedStalks ? { updatedStalks } : {}),
    });
  }
  return out;
}

export async function handleFrontierParetoRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId?: string
): Promise<boolean> {
  if (pathname !== '/api/ambient-mode/life-pareto') return false;
  if (!flagOn('FRONTIER_PARETO_PRECOMPILER')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || !isPlainObject(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const graph = parseGraphSpec(parsed.graph);
  const tomorrowPlan = parseNumRecord(parsed.tomorrowPlan);
  const stalks = parseStalks(parsed.stalks);
  const edges = parseEdges(parsed.edges);
  const candidates = parseCandidates(parsed.candidates);
  const targetVariable = isSafeKey(parsed.targetVariable) ? parsed.targetVariable : null;

  if (
    !graph ||
    !tomorrowPlan ||
    !stalks ||
    !edges ||
    !candidates ||
    !targetVariable ||
    !Array.isArray(parsed.observations) ||
    parsed.observations.length === 0 ||
    parsed.observations.length > MAX_OBSERVATIONS
  ) {
    sendJson(res, 400, { error: 'Invalid life pareto payload' });
    return true;
  }

  const observations: DailyObservation[] = [];
  for (const row of parsed.observations) {
    const validRow = parseNumRecord(row);
    if (!validRow) {
      sendJson(res, 400, { error: 'Invalid observation row in life pareto payload' });
      return true;
    }
    observations.push(validRow);
  }

  const input: LifeParetoInput = {
    graph,
    observations,
    tomorrowPlan,
    targetVariable,
    stalks,
    edges,
    candidates,
  };
  const solution = solveLifeParetoFrontier(input);
  if (userId && flagOn('FRONTIER_NIGHTLY_BEYOND_STACK')) {
    await saveNightlyBeyondInputs(userId, { paretoInput: input }).catch(() => false);
  }
  sendJson(res, 200, { success: true, solution });
  return true;
}
