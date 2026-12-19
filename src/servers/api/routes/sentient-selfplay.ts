/**
 * Sentient Mind S4 API Route (mounted in `twin-profile.ts`):
 * - POST /api/twin/sentient/selfplay — runs counterfactual self-play and safe
 *   Human-Agency-gated playbook promotion for the target user.
 *
 * Authenticated via `requireAdmin` (internal nightly batch/admin control plane),
 * bounded via `parseJsonBodySafe`, and gated behind `SENTIENT_COUNTERFACTUAL_SELFPLAY`
 * (byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-selfplay
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import type { CoachingStyleArm } from '../../../services/cognitive-loop/index.js';
import type { HumanAgencySignals } from '../../../services/mccl-agency/index.js';
import {
  runCounterfactualSelfPlay,
  SELFPLAY_TRIGGERS,
  type CounterfactualSelfPlayInput,
  type ReplayTurnTrace,
  type SelfPlayTriggerKey,
} from '../../../services/sentient-mind/counterfactual-selfplay.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const SELFPLAY_PATH = '/api/twin/sentient/selfplay';
const VALID_TRIGGERS: ReadonlySet<string> = new Set(Object.keys(SELFPLAY_TRIGGERS));
const VALID_STYLES: ReadonlySet<string> = new Set<CoachingStyleArm>([
  'socratic_question',
  'direct_reframe',
  'micro_action',
  'warm_validation',
  'intentional_silence',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function parseTrace(raw: unknown): ReplayTurnTrace | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.turnId !== 'string' || !t.turnId.trim()) return null;
  if (typeof t.triggerKey !== 'string' || !VALID_TRIGGERS.has(t.triggerKey)) return null;
  if (typeof t.originalStyle !== 'string' || !VALID_STYLES.has(t.originalStyle)) return null;
  if (typeof t.counterfactualStyle !== 'string' || !VALID_STYLES.has(t.counterfactualStyle)) {
    return null;
  }
  if (!isFiniteNum(t.originalOutcome) || !isFiniteNum(t.estimatedCounterfactualOutcome))
    return null;
  if (typeof t.ruptureSignal !== 'object' || t.ruptureSignal === null) return null;
  const r = t.ruptureSignal as Record<string, unknown>;
  if (
    !isFiniteNum(r.replyLengthRatio) ||
    !isFiniteNum(r.recentBargeIns) ||
    !isFiniteNum(r.curtPolitenessScore) ||
    !isFiniteNum(r.ignoredSuggestions) ||
    !isFiniteNum(r.warmthDelta)
  ) {
    return null;
  }
  return {
    turnId: t.turnId,
    triggerKey: t.triggerKey as SelfPlayTriggerKey,
    originalStyle: t.originalStyle as CoachingStyleArm,
    counterfactualStyle: t.counterfactualStyle as CoachingStyleArm,
    originalOutcome: t.originalOutcome,
    estimatedCounterfactualOutcome: t.estimatedCounterfactualOutcome,
    ruptureSignal: {
      replyLengthRatio: r.replyLengthRatio,
      recentBargeIns: r.recentBargeIns,
      curtPolitenessScore: r.curtPolitenessScore,
      ignoredSuggestions: r.ignoredSuggestions,
      warmthDelta: r.warmthDelta,
    },
  };
}

function parseAgencySignals(raw: unknown): HumanAgencySignals | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  if (
    !isFiniteNum(a.independentDecisionsCount) ||
    !isFiniteNum(a.realWorldFollowThroughRate) ||
    !isFiniteNum(a.calmEnergyScore) ||
    !isFiniteNum(a.humanConnectionRatio) ||
    !isFiniteNum(a.reassuranceLoopCount) ||
    !isFiniteNum(a.unsolicitedCheckInDependency)
  ) {
    return null;
  }
  return {
    independentDecisionsCount: a.independentDecisionsCount,
    realWorldFollowThroughRate: a.realWorldFollowThroughRate,
    calmEnergyScore: a.calmEnergyScore,
    humanConnectionRatio: a.humanConnectionRatio,
    reassuranceLoopCount: a.reassuranceLoopCount,
    unsolicitedCheckInDependency: a.unsolicitedCheckInDependency,
  };
}

function parseSelfPlayInput(body: Record<string, unknown>): CounterfactualSelfPlayInput | null {
  if (!Array.isArray(body.turns) || body.turns.length === 0 || body.turns.length > 16) return null;
  const turns: ReplayTurnTrace[] = [];
  for (const item of body.turns) {
    const parsed = parseTrace(item);
    if (!parsed) return null;
    turns.push(parsed);
  }
  const agencySignals = parseAgencySignals(body.agencySignals);
  if (!agencySignals) return null;
  return {
    turns,
    agencySignals,
  };
}

export async function handleSentientSelfPlayRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== SELFPLAY_PATH) return false;
  if (!flagOn('SENTIENT_COUNTERFACTUAL_SELFPLAY')) return false;

  // Internal nightly batch/admin control plane: end-user clients cannot self-author promotion gates.
  const admin = await requireAdmin(req, res);
  if (!admin) return true;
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
  const targetUserId =
    typeof rec.userId === 'string' && rec.userId.trim() ? rec.userId.trim() : admin.userId;

  const input = parseSelfPlayInput(rec);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid counterfactual self-play payload' });
    return true;
  }

  const report = await runCounterfactualSelfPlay(targetUserId, input);
  sendJson(res, 200, { success: true, report });
  return true;
}
