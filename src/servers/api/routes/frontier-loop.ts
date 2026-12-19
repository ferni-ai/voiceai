/**
 * Frontier 2027 Cognitive Loop API Routes (`/api/agents/cognitive-loop/{directive,consolidate}`).
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, flag-gated (`FRONTIER_COGNITIVE_LOOP`).
 * @module servers/api/routes/frontier-loop
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  applyOvernightLoopConsolidation,
  buildFrontierTurnDirective,
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
  type CognitivePlaybookEntry,
  type DecisionRuleEntry,
  type LiveTurnCue,
  type LowUpliftTurnTrace,
  type OvernightConsolidationInput,
  type ProspectiveIntentionEntry,
} from '../../../services/cognitive-loop/index.js';
import {
  buildSentientTurnDirective,
  calibrateUserOutcomePolicy,
  loadUserOntologyPredictions,
} from '../../../services/sentient-loop/closed-loop-orchestrator.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';

const MAX_UTTERANCE_LEN = 2000;
const MAX_BATCH_ITEMS = 16;

const VALID_STYLES: ReadonlySet<string> = new Set<CoachingStyleArm>([
  'socratic_question',
  'direct_reframe',
  'micro_action',
  'warm_validation',
  'intentional_silence',
]);
const sendJson = (res: ServerResponse, statusCode: number, data: unknown): void => {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
};
const asFiniteNumber = (val: unknown): number | undefined =>
  typeof val === 'number' && Number.isFinite(val) ? val : undefined;

function parseStyleFeedback(raw: unknown): Partial<Record<CoachingStyleArm, number>> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const out: Partial<Record<CoachingStyleArm, number>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (VALID_STYLES.has(k) && typeof v === 'number' && Number.isFinite(v)) {
      out[k as CoachingStyleArm] = v;
    }
  }
  return out;
}

function parsePlaybooks(raw: unknown): CognitivePlaybookEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .slice(0, MAX_BATCH_ITEMS)
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item, idx) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `pb-${idx + 1}`,
      trigger: typeof item.trigger === 'string' ? item.trigger.trim().slice(0, 120) : '',
      rule: typeof item.rule === 'string' ? item.rule.trim().slice(0, 240) : '',
      confidence: asFiniteNumber(item.confidence) ?? 0.7,
    }))
    .filter((p) => p.trigger.length > 0 && p.rule.length > 0);
}

function parseIntentions(raw: unknown): ProspectiveIntentionEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .slice(0, MAX_BATCH_ITEMS)
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item, idx) => ({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `int-${idx + 1}`,
      cueKeywords: Array.isArray(item.cueKeywords)
        ? item.cueKeywords
            .slice(0, 8)
            .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
            .map((k) => k.trim().toLowerCase().slice(0, 48))
        : [],
      prompt: typeof item.prompt === 'string' ? item.prompt.trim().slice(0, 240) : '',
      expiresAtIso:
        typeof item.expiresAtIso === 'string' && item.expiresAtIso.trim()
          ? item.expiresAtIso.trim().slice(0, 40)
          : new Date(Date.now() + 7 * 86_400_000).toISOString(),
      priority: asFiniteNumber(item.priority) ?? 0.6,
    }))
    .filter((i) => i.cueKeywords.length > 0 && i.prompt.length > 0);
}

function parseDecisionRules(raw: unknown): DecisionRuleEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .slice(0, MAX_BATCH_ITEMS)
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item, idx) => {
      const h = item.horizonDays;
      const horizonDays: 30 | 90 | 365 = h === 30 || h === 90 || h === 365 ? h : 90;
      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 64)
            : `dr-${idx + 1}`,
        domain:
          typeof item.domain === 'string' && item.domain.trim()
            ? item.domain.trim().toLowerCase().slice(0, 48)
            : 'general',
        lesson: typeof item.lesson === 'string' ? item.lesson.trim().slice(0, 240) : '',
        horizonDays,
        regretRisk: asFiniteNumber(item.regretRisk) ?? 0.5,
      };
    })
    .filter((d) => d.lesson.length > 0);
}

function parseLowUpliftTraces(raw: unknown): LowUpliftTurnTrace[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_BATCH_ITEMS) return null;
  const out: LowUpliftTurnTrace[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.trigger !== 'string' ||
      !rec.trigger.trim() ||
      rec.trigger.length > 120 ||
      typeof rec.styleUsed !== 'string' ||
      !VALID_STYLES.has(rec.styleUsed) ||
      asFiniteNumber(rec.upliftDelta) === undefined ||
      typeof rec.bargeIn !== 'boolean' ||
      typeof rec.ruptureDetected !== 'boolean' ||
      typeof rec.highStress !== 'boolean'
    ) {
      return null;
    }
    const triggerSlug = rec.trigger
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28);
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 48)
        : `${triggerSlug || `tr-${i + 1}`}-${rec.styleUsed}`.slice(0, 48);
    out.push({
      id,
      trigger: rec.trigger.trim(),
      styleUsed: rec.styleUsed as CoachingStyleArm,
      upliftDelta: rec.upliftDelta as number,
      bargeIn: rec.bargeIn,
      ruptureDetected: rec.ruptureDetected,
      highStress: rec.highStress,
    });
  }
  return out;
}

export async function handleFrontierLoopRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  const isDirective = pathname === '/api/agents/cognitive-loop/directive';
  const isConsolidate = pathname === '/api/agents/cognitive-loop/consolidate';
  if (!isDirective && !isConsolidate) return false;
  if (!flagOn('FRONTIER_COGNITIVE_LOOP')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (!isValidUserId(auth.userId)) {
    sendJson(res, 400, { error: 'Invalid authenticated user identifier' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  // null is either a body the parser already answered (too large, bad JSON, timeout) or the
  // JSON literal `null`, which it passes through unanswered.
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const body = parsed as Record<string, unknown>;
  // State is always the signed-in user's own; a body naming someone else is refused, not ignored.
  if (body.userId !== undefined && body.userId !== auth.userId) {
    sendJson(res, 403, { error: 'userId does not match the signed-in user' });
    return true;
  }

  if (isDirective) {
    if (
      typeof body.utteranceText !== 'string' ||
      body.utteranceText.trim().length === 0 ||
      body.utteranceText.length > MAX_UTTERANCE_LEN
    ) {
      sendJson(res, 400, { error: 'utteranceText must be a non-empty string up to 2000 chars' });
      return true;
    }

    const state = await loadUserCognitiveState(auth.userId);
    const cue: LiveTurnCue = {
      utteranceText: body.utteranceText,
      domain: typeof body.domain === 'string' ? body.domain.slice(0, 48) : undefined,
      observedEnergy: asFiniteNumber(body.observedEnergy),
      observedStress: asFiniteNumber(body.observedStress),
      observedCognitiveLoad: asFiniteNumber(body.observedCognitiveLoad),
      nowIso: typeof body.nowIso === 'string' ? body.nowIso.slice(0, 40) : undefined,
    };
    const directive = buildFrontierTurnDirective(state, cue);
    const db = flagOn('SENTIENT_CLOSED_LOOP_ENGINE') ? getFirestoreDb() : null;
    const snap = db
      ? calibrateUserOutcomePolicy(await loadUserOntologyPredictions(db, auth.userId), {
          nowIso: cue.nowIso,
        })
      : null;
    const sentient = await buildSentientTurnDirective({
      safetyHold: body.safetyHold === true,
      domain: cue.domain,
      calibrationSnapshot: snap,
      userId: auth.userId,
      db,
    });
    if (sentient && !sentient.suppressed) directive.promptDirective += ` ${sentient.directive}`;
    sendJson(res, 200, { success: true, directive, ...(sentient ? { sentient } : {}) });
    return true;
  }

  const dayEnergy = asFiniteNumber(body.observedDayEnergy);
  const dayStress = asFiniteNumber(body.observedDayStress);
  const dayLoad = asFiniteNumber(body.observedDayCognitiveLoad);
  if (dayEnergy === undefined || dayStress === undefined || dayLoad === undefined) {
    sendJson(res, 400, {
      error:
        'observedDayEnergy, observedDayStress, and observedDayCognitiveLoad are required numbers',
    });
    return true;
  }

  const sttEnabled = flagOn('FRONTIER_SLEEP_TRAJECTORY_DISTILLER');
  let lowUpliftTraces: LowUpliftTurnTrace[] | undefined;
  if (sttEnabled && body.lowUpliftTraces !== undefined) {
    const parsedTraces = parseLowUpliftTraces(body.lowUpliftTraces);
    if (!parsedTraces) {
      sendJson(res, 400, { error: 'Invalid lowUpliftTraces payload' });
      return true;
    }
    lowUpliftTraces = parsedTraces;
  }

  const current = await loadUserCognitiveState(auth.userId);
  const input: OvernightConsolidationInput = {
    nowIso: typeof body.nowIso === 'string' ? body.nowIso.slice(0, 40) : undefined,
    observedDayEnergy: dayEnergy,
    observedDayStress: dayStress,
    observedDayCognitiveLoad: dayLoad,
    styleFeedback: parseStyleFeedback(body.styleFeedback),
    newPlaybooks: parsePlaybooks(body.newPlaybooks),
    newCautions: Array.isArray(body.newCautions)
      ? body.newCautions
          .slice(0, MAX_BATCH_ITEMS)
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .map((c) => c.trim().slice(0, 240))
      : undefined,
    newIntentions: parseIntentions(body.newIntentions),
    newDecisionRules: parseDecisionRules(body.newDecisionRules),
    ...(lowUpliftTraces ? { lowUpliftTraces } : {}),
  };

  const consolidated = applyOvernightLoopConsolidation(current, input);
  const saved = await saveUserCognitiveState(consolidated.updatedState);

  sendJson(res, 200, {
    success: true,
    persisted: saved.persisted,
    expiredIntentionsPruned: consolidated.expiredIntentionsPruned,
    ...(sttEnabled ? { distilledTrajectories: consolidated.distilledTrajectories } : {}),
    nextDayBrief: consolidated.nextDayBrief,
    state: saved.state,
  });
  return true;
}
