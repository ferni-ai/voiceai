/**
 * Post-Frontier P5 API Routes (mounted inside `frontier-scm.ts`):
 * - POST /api/ambient-mode/scm/post-frontier/avoidance-voids
 * - POST /api/ambient-mode/scm/post-frontier/rehearsal
 * - POST /api/ambient-mode/scm/post-frontier/akrasia-profile
 * - POST /api/ambient-mode/scm/post-frontier/conformal-scm
 * - POST /api/ambient-mode/scm/post-frontier/human-growth
 *
 * Flag-gated behind `POST_FRONTIER_FULL_SYNTHESIS` (default `off`).
 * @module servers/api/routes/post-frontier-synthesis
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import type { CausalGraphSpec, DailyObservation } from '../../../services/personal-scm/index.js';
import {
  estimateAkrasiaProfile,
  evaluateConformalScmIntervention,
  evaluateHumanGrowthTrajectory,
  type HumanGrowthCheckpoint,
  type ObservedTemporalChoice,
} from '../../../services/post-frontier/akrasia-aci-growth.js';
import {
  detectAvoidanceVoidsH2,
  simulateRelationshipRehearsal,
  type CommunicationStyle,
  type Point3D,
  type TopicAnchor3D,
} from '../../../services/post-frontier/tda-voids-and-rehearsal.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getVerifiedUserId } from '../request-identity.js';

const PREFIX = '/api/ambient-mode/scm/post-frontier/';
const VALID_STYLES = new Set<CommunicationStyle>([
  'direct',
  'analytical',
  'collaborative',
  'defensive',
]);

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPoint3D = (v: unknown): v is Point3D =>
  Array.isArray(v) && v.length === 3 && v.every(isNum);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function handleAvoidanceVoids(body: Record<string, unknown>, res: ServerResponse): void {
  if (!Array.isArray(body.trajectory) || !Array.isArray(body.topics)) {
    sendJson(res, 400, { error: 'Invalid avoidance voids payload' });
    return;
  }
  const trajectory = body.trajectory.filter(isPoint3D);
  const topics: TopicAnchor3D[] = [];
  for (const t of body.topics) {
    if (!isObj(t) || typeof t.topic !== 'string' || !isPoint3D(t.centroid)) {
      sendJson(res, 400, { error: 'Invalid topic anchor' });
      return;
    }
    topics.push({ topic: t.topic, centroid: t.centroid });
  }
  const analysis = detectAvoidanceVoidsH2({
    trajectory,
    topics,
    ...(isNum(body.regimeSplitThreshold)
      ? { regimeSplitThreshold: body.regimeSplitThreshold }
      : {}),
  });
  sendJson(res, 200, { success: true, analysis });
}

function handleRehearsal(body: Record<string, unknown>, res: ServerResponse): void {
  if (
    typeof body.otherLabel !== 'string' ||
    typeof body.otherStyle !== 'string' ||
    !VALID_STYLES.has(body.otherStyle as CommunicationStyle) ||
    typeof body.misunderstandingAxis !== 'string' ||
    typeof body.paretoBridgeAxis !== 'string' ||
    (body.stakesLevel !== 'low' && body.stakesLevel !== 'medium' && body.stakesLevel !== 'high')
  ) {
    sendJson(res, 400, { error: 'Invalid rehearsal payload' });
    return;
  }
  const plan = simulateRelationshipRehearsal({
    otherLabel: body.otherLabel,
    otherStyle: body.otherStyle as CommunicationStyle,
    misunderstandingAxis: body.misunderstandingAxis,
    paretoBridgeAxis: body.paretoBridgeAxis,
    stakesLevel: body.stakesLevel,
  });
  sendJson(res, 200, { success: true, plan });
}

function handleAkrasia(body: Record<string, unknown>, res: ServerResponse): void {
  if (!Array.isArray(body.choices) || body.choices.length === 0) {
    sendJson(res, 400, { error: 'Invalid akrasia choices payload' });
    return;
  }
  const choices: ObservedTemporalChoice[] = [];
  for (const c of body.choices) {
    if (
      !isObj(c) ||
      typeof c.domain !== 'string' ||
      !isNum(c.hourOfDay) ||
      !isNum(c.immediateReward) ||
      !isNum(c.delayedReward) ||
      !isNum(c.delayHours) ||
      typeof c.choseImmediate !== 'boolean'
    ) {
      sendJson(res, 400, { error: 'Invalid choice item' });
      return;
    }
    choices.push({
      domain: c.domain,
      hourOfDay: c.hourOfDay,
      immediateReward: c.immediateReward,
      delayedReward: c.delayedReward,
      delayHours: c.delayHours,
      choseImmediate: c.choseImmediate,
    });
  }
  sendJson(res, 200, { success: true, profile: estimateAkrasiaProfile(choices) });
}

function parseGraphSpec(raw: unknown): CausalGraphSpec | null {
  if (!isObj(raw) || !Array.isArray(raw.variables) || !isObj(raw.parents)) return null;
  if (!raw.variables.every((v): v is string => typeof v === 'string' && v.trim().length > 0)) {
    return null;
  }
  const parents: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw.parents)) {
    if (!Array.isArray(v) || !v.every((item): item is string => typeof item === 'string')) {
      return null;
    }
    parents[k] = v;
  }
  return { variables: raw.variables, parents };
}

function handleConformalScm(body: Record<string, unknown>, res: ServerResponse): void {
  const graph = parseGraphSpec(body.graph);
  if (
    !graph ||
    !Array.isArray(body.observations) ||
    !isObj(body.observedDay) ||
    !isObj(body.interventions) ||
    typeof body.targetVariable !== 'string' ||
    !Array.isArray(body.historicalTargetResiduals) ||
    !body.historicalTargetResiduals.every(isNum)
  ) {
    sendJson(res, 400, { error: 'Invalid conformal SCM payload' });
    return;
  }
  const result = evaluateConformalScmIntervention({
    graph,
    observations: body.observations as DailyObservation[],
    observedDay: body.observedDay as Record<string, number>,
    interventions: body.interventions as Record<string, number>,
    targetVariable: body.targetVariable,
    historicalTargetResiduals: body.historicalTargetResiduals,
    ...(isNum(body.targetAlpha) ? { targetAlpha: body.targetAlpha } : {}),
  });
  sendJson(res, 200, { success: true, result });
}

function handleHumanGrowth(body: Record<string, unknown>, res: ServerResponse): void {
  if (!Array.isArray(body.checkpoints)) {
    sendJson(res, 400, { error: 'Invalid human growth checkpoints payload' });
    return;
  }
  const checkpoints: HumanGrowthCheckpoint[] = [];
  for (const cp of body.checkpoints) {
    if (
      !isObj(cp) ||
      typeof cp.periodLabel !== 'string' ||
      !isNum(cp.brierScore) ||
      !isNum(cp.emotionalRecoveryHours) ||
      !isNum(cp.delegationRate) ||
      !isNum(cp.conflictRepairHours) ||
      !isNum(cp.scaffoldingLevel)
    ) {
      sendJson(res, 400, { error: 'Invalid checkpoint item' });
      return;
    }
    checkpoints.push({
      periodLabel: cp.periodLabel,
      brierScore: cp.brierScore,
      emotionalRecoveryHours: cp.emotionalRecoveryHours,
      delegationRate: cp.delegationRate,
      conflictRepairHours: cp.conflictRepairHours,
      scaffoldingLevel: cp.scaffoldingLevel,
    });
  }
  sendJson(res, 200, { success: true, report: evaluateHumanGrowthTrajectory(checkpoints) });
}

export async function handlePostFrontierSynthesisRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith(PREFIX)) return false;
  if (!flagOn('POST_FRONTIER_FULL_SYNTHESIS')) return false;

  if (!getVerifiedUserId(req)) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (!isObj(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const action = pathname.slice(PREFIX.length);
  if (action === 'avoidance-voids') handleAvoidanceVoids(parsed, res);
  else if (action === 'rehearsal') handleRehearsal(parsed, res);
  else if (action === 'akrasia-profile') handleAkrasia(parsed, res);
  else if (action === 'conformal-scm') handleConformalScm(parsed, res);
  else if (action === 'human-growth') handleHumanGrowth(parsed, res);
  else return false;
  return true;
}
