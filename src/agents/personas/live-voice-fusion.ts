/**
 * Beyond-Frontier 2027 Wire 1 — Live Voice Turn & Prosody Fusion
 *
 * Runs synchronously (0ms I/O) inside `friendNotes` (called on every voice turn
 * from `turn-request.ts`) behind `FRONTIER_LIVE_VOICE_FUSION` (default `off`).
 *
 * Composes merged production engines without duplicating them:
 * 1. `src/services/cognitive/trait-state-model.ts` (#5458) — per-call Kalman state
 * 2. `src/services/epistemic-repair/rupture-repair.ts` (#5512) — alliance rupture repair
 * 3. `src/intelligence/detectors/voice-mismatch.ts` — live acoustic–lexical mismatch
 * 4. `src/services/epistemic-repair/epistemic-engine.ts` (#5512) — anti-sycophancy friction
 *
 * Strictly fail-closed on crisis, call-level crisisRisk, heavy moments, support holds,
 * careful turns, and minor-care / safety holds (`writeHeld`).
 *
 * @module agents/personas/live-voice-fusion
 */

import type { llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { detectVoiceTextMismatch } from '../../intelligence/index.js';
import {
  createInitialTraitState,
  updateTraitState,
  type TraitStateSnapshot,
} from '../../services/cognitive/index.js';
import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
} from '../../services/epistemic-repair/index.js';
import type { VoiceEmotionResult } from '../../speech/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { callerTurnsOf } from './happy-exits.js';
import { withHeavyMoment } from './heavy-turn.js';
import { supportHeld } from './turn-candor.js';
import { withCrisisRisk } from './turn-holds.js';

const sessionSnapshots = new WeakMap<object, TraitStateSnapshot>();

const CURT_SHUTDOWN_RE =
  /^\s*(sure|fine|ok(ay)?|whatever|never\s*mind|got\s*it|thanks|all\s*good)[.,!\s]*(thanks|fine|whatever|ok(ay)?)?[.,!\s]*$/i;
const HIGH_CONVICTION_RE =
  /\b(100%\s*(sure|certain)|definitely\s+going\s+to|no\s+doubt|guaranteed|already\s+decided|can['’]?t\s+go\s+wrong)\b/i;
const HIGH_STAKES_RE =
  /\b(quit(\s+my)?\s+job|invest|all\s+my\s+savings|sign\s+the\s+(lease|contract|offer)|move\s+across|drop\s+out|break\s+up|sell\s+(my|the)\s+(house|company))\b/i;
const HEDGE_RE = /\b(might\s+be\s+wrong|risk|downside|unless|what\s+if\s+it\s+fails|trade-?off)\b/i;

interface SessionView {
  userData?: {
    userId?: unknown;
    minorHeld?: unknown;
    voiceEmotion?: VoiceEmotionResult;
    recentBargeIns?: unknown;
    services?: { sessionId?: unknown };
  };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
}

function readSessionContext(session: object): {
  userId?: string;
  sessionId?: string;
  minorFlag: boolean;
  voiceEmotion?: VoiceEmotionResult;
  recentBargeIns: number;
} {
  const ud = (session as SessionView).userData;
  const userId = typeof ud?.userId === 'string' && ud.userId ? ud.userId : undefined;
  const sessionId =
    typeof ud?.services?.sessionId === 'string' && ud.services.sessionId
      ? ud.services.sessionId
      : undefined;
  const minorFlag = ud?.minorHeld === true;
  const voiceEmotion =
    ud?.voiceEmotion && typeof ud.voiceEmotion.primary === 'string' ? ud.voiceEmotion : undefined;
  const rawBarge = typeof ud?.recentBargeIns === 'number' ? ud.recentBargeIns : 0;
  return {
    userId,
    sessionId,
    minorFlag,
    voiceEmotion,
    recentBargeIns: Number.isFinite(rawBarge) ? Math.max(0, Math.min(10, Math.floor(rawBarge))) : 0,
  };
}

function updateSessionKalman(
  session: object,
  voiceEmotion: VoiceEmotionResult | undefined,
  said: string
): TraitStateSnapshot {
  const prev = sessionSnapshots.get(session) ?? createInitialTraitState();
  const stress = voiceEmotion ? clamp01(voiceEmotion.stressLevel) : undefined;
  const energy = voiceEmotion
    ? clamp01(0.5 + 0.35 * voiceEmotion.arousal + 0.15 * voiceEmotion.valence)
    : undefined;
  const next = updateTraitState(prev, {
    stateSignals: {
      ...(stress !== undefined ? { stressLevel: stress } : {}),
      ...(energy !== undefined ? { energyReserve: energy } : {}),
      cognitiveLoad: clamp01(Math.min(1, said.length / 260) * 0.6 + (stress ?? 0.35) * 0.4),
    },
  });
  sessionSnapshots.set(session, next);
  return next;
}

function computeReplyLengthRatio(callerTurns: string[], said: string): number {
  const prior = callerTurns.length > 1 ? callerTurns.slice(0, -1) : [];
  if (prior.length === 0) return 1;
  const meanPrior = prior.reduce((sum, t) => sum + t.trim().length, 0) / prior.length;
  if (meanPrior < 12) return 1;
  return Math.max(0.05, Math.min(2, said.trim().length / meanPrior));
}

/**
 * Returns a single concise live-voice fusion note for `friendNotes`, or `''`
 * when disabled, no signal crosses threshold, or any safety/care hold is active.
 */
export function liveVoiceFusionNote(
  chatCtx: llm.ChatContext,
  session: object,
  said: string,
  opts: { careful?: boolean; env?: Env } = {}
): string {
  const env = opts.env ?? process.env;
  if (!flagOn('FRONTIER_LIVE_VOICE_FUSION', env)) return '';
  if (opts.careful || !said.trim()) return '';

  const ctx = readSessionContext(session);
  if (ctx.minorFlag || writeHeld(ctx.userId, ctx.sessionId, env)) return '';
  if (withCrisisRisk(session, said, undefined)?.crisisRisk) return '';

  const callerTurns = callerTurnsOf(chatCtx);
  if (withHeavyMoment(undefined, chatCtx)?.heavy) return '';
  if (supportHeld(session, said, false)) return '';

  const snapshot = updateSessionKalman(session, ctx.voiceEmotion, said);
  const replyLengthRatio = computeReplyLengthRatio(callerTurns, said);
  const curtPolitenessScore = CURT_SHUTDOWN_RE.test(said) ? 0.85 : 0;
  const warmthDelta = ctx.voiceEmotion ? Math.max(-1, Math.min(1, ctx.voiceEmotion.valence)) : 0;

  // 1. Alliance micro-rupture repair takes precedence over coaching/friction
  const rupture = assessAllianceRupture({
    replyLengthRatio,
    recentBargeIns: ctx.recentBargeIns,
    curtPolitenessScore,
    ignoredSuggestions: curtPolitenessScore > 0 && replyLengthRatio < 0.45 ? 2 : 0,
    warmthDelta,
  });
  if (rupture.ruptureDetected) {
    return rupture.repairDirective;
  }

  // 2. Live acoustic–lexical mismatch via canonical voice-mismatch.ts
  if (ctx.voiceEmotion) {
    const mismatch = detectVoiceTextMismatch(said, ctx.voiceEmotion);
    if (mismatch.detected && mismatch.shouldSurface) {
      const stressMean = snapshot.liveState.stressLevel.mean;
      const paceCue = stressMean >= 0.6 ? ' Slow your pace and keep it brief.' : '';
      return `${mismatch.suggestedApproach}${paceCue}`;
    }
  }

  // 3. Bayesian epistemic anti-sycophancy on high-stakes unhedged certainty
  if (
    snapshot.liveState.stressLevel.mean < 0.72 &&
    HIGH_CONVICTION_RE.test(said) &&
    HIGH_STAKES_RE.test(said)
  ) {
    const epistemic = evaluateEpistemicAntiSycophancy({
      claimConfidence: 0.92,
      supportingEvidenceCount: 1,
      counterEvidenceCount: HEDGE_RE.test(said) ? 2 : 0,
      stakes: 0.88,
      domainRegretRate: 0.45,
      candidateAgreement: 0.88,
      candidateFalsification: 0.1,
    });
    if (epistemic.sycophancyBlocked) {
      return epistemic.calibratedFrictionDirective;
    }
  }

  return '';
}
