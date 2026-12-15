/**
 * Live Voice Coaching Overlay (L4 Orchestration):
 *
 * Wires the three off-by-default superintelligent coaching engines into the
 * live per-turn injection builder without touching latency-critical I/O:
 * - MAGIC_FIRST_CALL -> 4-beat natural first-call choreography
 * - SUBCONSCIOUS_STRATEGIST -> precomputed deep coaching hypotheses brief
 * - OUTCOME_ADAPTIVE_COACH -> per-user move selection & R:Q >= 2 balance
 *
 * All caches are bounded in-memory per user/session and cleared on session end.
 *
 * @module agents/processors/superhuman-coaching-wire
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  buildFirstCallDirection,
  recordCoachingMoveOutcome,
  renderStrategistBrief,
  selectCoachingStance,
  type AdaptiveCoachProfile,
  type CoachingMove,
  type FirstCallState,
  type MoveOutcome,
  type StrategistBrief,
  type TurnCoachingState,
} from '../../services/coaching/index.js';

export interface LiveCoachingOverlayContext {
  readonly userId: string;
  readonly sessionId?: string;
  readonly turnNumber?: number;
  readonly isFirstCall?: boolean;
  readonly callerNameKnown?: boolean;
  readonly acuteDistress?: boolean;
  readonly crisisRisk?: boolean;
  readonly rationalizingLoop?: boolean;
  readonly sharedWin?: boolean;
  readonly lowEnergy?: boolean;
  readonly relationshipDepth?: TurnCoachingState['relationshipDepth'];
}

export interface LiveCoachingOverlayBlock {
  readonly category: 'magic_first_call' | 'subconscious_strategist' | 'outcome_adaptive_coach';
  readonly content: string;
  readonly priority: number;
}

const MAX_CACHE_ENTRIES = 500;
const briefCache = new Map<string, StrategistBrief>();
const profileCache = new Map<string, AdaptiveCoachProfile>();
const firstCallProgress = new Map<string, Partial<FirstCallState>>();

function setBounded<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

/** Store the latest asynchronously computed StrategistBrief for a caller. */
export function setCachedStrategistBrief(userId: string, brief: StrategistBrief): void {
  setBounded(briefCache, userId, brief);
}

/** Read a caller's latest precomputed StrategistBrief, if any. */
function getCachedStrategistBrief(userId: string): StrategistBrief | null {
  return briefCache.get(userId) ?? null;
}

/** Update a caller's adaptive coaching profile when a move outcome is observed. */
export function recordLiveCoachingOutcome(
  userId: string,
  move: CoachingMove,
  outcome: MoveOutcome
): AdaptiveCoachProfile {
  const prev = profileCache.get(userId) ?? { userId, moveStats: {} };
  const next = recordCoachingMoveOutcome(prev, move, outcome);
  setBounded(profileCache, userId, next);
  return next;
}

/** Record per-call reflection/question counts so R:Q >= 2 stays calibrated live. */
export function updateLiveCallRqCounts(
  userId: string,
  callReflections: number,
  callQuestions: number
): void {
  const prev = profileCache.get(userId) ?? { userId, moveStats: {} };
  setBounded(profileCache, userId, { ...prev, callReflections, callQuestions });
}

/** Drop per-session state at disconnect so caches never leak across calls. */
export function clearLiveCoachingSession(sessionId: string, userId?: string): void {
  firstCallProgress.delete(sessionId);
  if (userId) {
    briefCache.delete(userId);
    profileCache.delete(userId);
  }
}

/**
 * Build flag-gated coaching overlay injections for a live voice turn.
 * Returns an empty array when all three flags are off (the default).
 */
export function buildLiveCoachingOverlay(
  ctx: LiveCoachingOverlayContext,
  env: Env = process.env
): LiveCoachingOverlayBlock[] {
  if (ctx.crisisRisk) return [];

  const blocks: LiveCoachingOverlayBlock[] = [];

  // 1. Magic First-3-Minutes Onboarding (MAGIC_FIRST_CALL)
  if (flagOn('MAGIC_FIRST_CALL', env) && ctx.isFirstCall) {
    const saved = ctx.sessionId ? firstCallProgress.get(ctx.sessionId) : undefined;
    const dir = buildFirstCallDirection({
      isFirstCall: true,
      turnNumber: ctx.turnNumber ?? 1,
      callerNameKnown: ctx.callerNameKnown ?? false,
      topOfMindCaptured: saved?.topOfMindCaptured ?? (ctx.turnNumber ?? 1) >= 2,
      instantWinDelivered: saved?.instantWinDelivered ?? false,
      callbackScheduled: saved?.callbackScheduled ?? false,
      acuteDistress: ctx.acuteDistress,
      crisisRisk: ctx.crisisRisk,
    });
    if (dir) {
      blocks.push({
        category: 'magic_first_call',
        content: `[FIRST CALL FLOW] ${dir.instruction}`,
        priority: 74,
      });
    }
  }

  // 2. Deep Subconscious Strategist Brief (SUBCONSCIOUS_STRATEGIST)
  if (flagOn('SUBCONSCIOUS_STRATEGIST', env)) {
    const brief = getCachedStrategistBrief(ctx.userId);
    const rendered = renderStrategistBrief(brief, {
      crisisRisk: ctx.crisisRisk,
      acuteDistress: ctx.acuteDistress,
    });
    if (rendered) {
      blocks.push({
        category: 'subconscious_strategist',
        content: rendered,
        priority: 71,
      });
    }
  }

  // 3. Outcome-Adaptive Coaching Stance (OUTCOME_ADAPTIVE_COACH)
  if (flagOn('OUTCOME_ADAPTIVE_COACH', env)) {
    const profile = profileCache.get(ctx.userId) ?? { userId: ctx.userId, moveStats: {} };
    const stance = selectCoachingStance(profile, {
      acuteDistress: ctx.acuteDistress,
      crisisRisk: ctx.crisisRisk,
      rationalizingLoop: ctx.rationalizingLoop,
      sharedWin: ctx.sharedWin,
      lowEnergy: ctx.lowEnergy,
      relationshipDepth: ctx.relationshipDepth ?? (ctx.isFirstCall ? 'new' : 'building'),
    });
    blocks.push({
      category: 'outcome_adaptive_coach',
      content: `[COACHING STANCE: ${stance.primaryMove} | candor=${stance.candorLevel}] ${stance.promptGuidance} ${stance.agencyReminder}`,
      priority: 70,
    });
  }

  return blocks;
}
