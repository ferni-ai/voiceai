/**
 * Sub-Second Preemptive Turn Bridge & Zero-False-Start Guard (`PREEMPTIVE_SUBSECOND_BRIDGE`).
 *
 * Captures the session's initial `endpointing.minDelay` baseline (never inflating to 420/450 ms on
 * `speaking` or detail requests), pre-tightens to `min(60 ms, baseline)` on complete punctuated
 * non-setup statements once stable (`>= 50 ms`), VAP-ready (`>= 0.56`), VAD-ended (`listening`),
 * or finalized — never tightening mid-utterance while `speaking` and never clobbering active
 * Smart-Turn holds (`1,200-2,100 ms`). Restores baseline on continuation/detail requests and holds
 * trailing-tag setup clauses on interims and finals until a `>= 3`-word closing punchline lands.
 *
 * @module agents/multi-agent/preemptive-subsecond-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { pauseHoldHolding, updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import {
  isIncompleteMidThoughtClause,
  MID_THOUGHT_HOLD_MS,
} from '../../speech/turn-taking/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { endpointingDelays } from '../shared/turn-patience.js';
import { queueSessionPreSpeechBreath } from './duplex-living-dsp.js';
import { callerRequestedDetail, isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import {
  commitSpeculativeVap,
  getSpeculativeVapSnapshot,
  observeSpeculativeVap,
} from './living-voice-rhythm.js';
import { isSmartTurnHoldActive } from './smart-turn-vad-eot.js';
import {
  armSpeculativeSonicTurn,
  resetSpeculativeSonicTurn,
  resolveSpeculativeSonicCommit,
} from './speculative-sonic-pregen.js';
import type { EndpointingSessionLike } from './speculative-turn-actuator.js';

const log = createLogger({ module: 'PreemptiveSubsecondBridge' });
const PRE_FINAL_MIN_DELAY_MS = 60;
const TRAILING_TAG_HOLD_DELAY_MS = 380;
const MIN_STABLE_WORDS = 4;
const MIN_POST_HOLD_PUNCHLINE_WORDS = 3;
const STABILITY_WINDOW_MS = 50;
const VAP_READY_PROB = 0.56;
const TERMINAL_PUNCT_RE = /[.?!]["')\]]*$/;

interface SessionWithEndpointingOptions extends EndpointingSessionLike {
  readonly sessionOptions?: {
    readonly turnHandling?: { readonly endpointing?: { readonly minDelay?: unknown } };
  };
}
interface InterimBridgeEvaluation {
  readonly action: 'pre_tighten' | 'hold_for_tag' | 'restore_base' | 'wait';
  readonly appliedMinDelayMs: number | null;
  readonly reason: string;
}
interface InterimBridgeSnapshot {
  readonly preTightenCount: number;
  readonly tagHoldCount: number;
  readonly resetCount: number;
}
interface RustTurnState {
  readonly hasTrailingInhale: boolean;
  readonly vapEndProb: number;
}
interface EvalParams {
  readonly transcript: string;
  readonly isFinal: boolean;
  readonly nowMs: number;
  readonly hasTrailingInhale?: boolean;
  readonly vapEndProb?: number;
  readonly agentSpeaking?: boolean;
  readonly callerSpeaking?: boolean;
  readonly vadEnded?: boolean;
}
interface DelayController {
  readonly applyDelay: (minDelay: number) => void;
  readonly applyDetailBaseline: () => void;
  readonly restoreBaseline: () => void;
}
interface BridgeListeners {
  readonly onTranscript: (ev: unknown) => void;
  readonly onUserState: (ev: unknown) => void;
  readonly onAgentState: (ev: unknown) => void;
}

const normalizeClause = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();
const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;
const waitResult = (reason: string): InterimBridgeEvaluation => ({
  action: 'wait',
  appliedMinDelayMs: null,
  reason,
});

function resolveBaselineMinDelayMs(session: EndpointingSessionLike, env: Env): number {
  const configured = (session as SessionWithEndpointingOptions).sessionOptions?.turnHandling
    ?.endpointing?.minDelay;
  if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
    return Math.round(configured);
  }
  return endpointingDelays(env).minEndpointingDelay;
}

/** Pure per-session tracker deciding when an interim is finished vs. mid-setup for a punchline. */
class PreemptiveSubsecondTracker {
  private readonly tightenedMinDelayMs: number;
  private readonly tagHoldMinDelayMs: number;
  private lastInterimNorm = '';
  private lastInterimAtMs = 0;
  private stableHits = 0;
  private tightenedThisTurn = false;
  private tightenedClauseNorm = '';
  private heldThisTurn = false;
  private heldClauseNorm = '';
  private preTightenCount = 0;
  private tagHoldCount = 0;
  private resetCount = 0;

  constructor(private readonly baselineMinDelayMs: number) {
    this.tightenedMinDelayMs = Math.min(PRE_FINAL_MIN_DELAY_MS, baselineMinDelayMs);
    this.tagHoldMinDelayMs = Math.max(TRAILING_TAG_HOLD_DELAY_MS, baselineMinDelayMs);
  }

  private recordStability(norm: string, nowMs: number): void {
    if (norm === this.lastInterimNorm) {
      if (nowMs - this.lastInterimAtMs >= STABILITY_WINDOW_MS) this.stableHits += 1;
      return;
    }
    this.lastInterimNorm = norm;
    this.lastInterimAtMs = nowMs;
    this.stableHits = 1;
  }

  private holdForTag(
    reason: string,
    norm: string,
    delayMs = this.tagHoldMinDelayMs
  ): InterimBridgeEvaluation {
    if (!this.heldThisTurn) {
      this.heldThisTurn = true;
      this.tagHoldCount += 1;
    }
    this.heldClauseNorm = norm;
    this.clearTighten();
    return { action: 'hold_for_tag', appliedMinDelayMs: delayMs, reason };
  }

  private preTighten(norm: string, reason: string): InterimBridgeEvaluation {
    if (!this.tightenedThisTurn) {
      this.tightenedThisTurn = true;
      this.preTightenCount += 1;
    }
    this.tightenedClauseNorm = norm;
    return { action: 'pre_tighten', appliedMinDelayMs: this.tightenedMinDelayMs, reason };
  }

  private isContinuation(norm: string, hasPunct: boolean, isDangling: boolean): boolean {
    return this.tightenedThisTurn && norm !== this.tightenedClauseNorm && (!hasPunct || isDangling);
  }

  private isPostHoldPunchline(raw: string, norm: string, ok: boolean): boolean {
    return (
      this.heldThisTurn &&
      norm !== this.heldClauseNorm &&
      ok &&
      !isTrailingTagSetupClause(raw) &&
      wordCount(raw) >= MIN_POST_HOLD_PUNCHLINE_WORDS
    );
  }

  private evaluatePreTighten(
    raw: string,
    norm: string,
    hasPunct: boolean,
    postHold: boolean,
    params: EvalParams
  ): InterimBridgeEvaluation {
    const vapReady = (params.vapEndProb ?? 0) >= VAP_READY_PROB;
    const vadEnded = params.vadEnded === true;
    const stable = this.stableHits >= 2 || params.isFinal || vapReady || vadEnded;
    if (callerRequestedDetail(raw) || !(hasPunct || vapReady) || !stable) {
      return waitResult('awaiting_stability');
    }
    if (params.callerSpeaking && !params.isFinal) return waitResult('caller_speaking');
    const reason = postHold
      ? 'post_hold_punchline'
      : vapReady
        ? 'vap_end_prob'
        : vadEnded
          ? 'vad_ended_punctuated_clause'
          : 'stable_punctuated_interim';
    return this.preTighten(norm, reason);
  }

  clearTighten(): void {
    this.tightenedThisTurn = false;
    this.tightenedClauseNorm = '';
  }

  evaluateInterim(params: EvalParams): InterimBridgeEvaluation {
    if (params.agentSpeaking) return waitResult('agent_speaking');
    const raw = params.transcript.trim();
    if (!raw) return waitResult('empty');

    const norm = normalizeClause(raw);
    this.recordStability(norm, params.nowMs);
    const hasPunct = TERMINAL_PUNCT_RE.test(raw);
    const isMidThought = isIncompleteMidThoughtClause(raw);

    if (this.isContinuation(norm, hasPunct, isMidThought)) {
      this.clearTighten();
      return {
        action: 'restore_base',
        appliedMinDelayMs: this.baselineMinDelayMs,
        reason: 'continuation_after_tighten',
      };
    }

    const holdEligible = wordCount(raw) >= 2 || params.isFinal || params.vadEnded;
    if (isMidThought && !this.heldThisTurn && holdEligible) {
      const midHoldMs = Math.max(MID_THOUGHT_HOLD_MS, this.baselineMinDelayMs);
      return this.holdForTag('mid_thought_clause_hold', norm, midHoldMs);
    }

    const postHold = this.isPostHoldPunchline(raw, norm, hasPunct && !isMidThought);
    const minWords = postHold ? MIN_POST_HOLD_PUNCHLINE_WORDS : MIN_STABLE_WORDS;
    if (isMidThought || wordCount(raw) < minWords) return waitResult('incomplete_clause');
    if (params.hasTrailingInhale) return this.holdForTag('rust_trailing_inhale', norm);
    if (isTrailingTagSetupClause(raw)) return this.holdForTag('setup_clause_tag_guard', norm);
    return this.evaluatePreTighten(raw, norm, hasPunct, postHold, params);
  }

  resetTurn(): void {
    this.lastInterimNorm = '';
    this.lastInterimAtMs = 0;
    this.stableHits = 0;
    this.clearTighten();
    this.heldThisTurn = false;
    this.heldClauseNorm = '';
    this.resetCount += 1;
  }

  snapshot(): InterimBridgeSnapshot {
    const { preTightenCount, tagHoldCount, resetCount } = this;
    return { preTightenCount, tagHoldCount, resetCount };
  }
}

function syncPauseHoldForAction(
  sessionId: string,
  action: 'end_turn' | 'hold_turn',
  vapEndProb: number,
  env: Env,
  holdWaitMs = 650
): boolean {
  if (!flagOn('SONIC_CLAUSE_STREAM_FLUSH', env)) return false;
  updatePauseHoldEotHint(sessionId, {
    action,
    recommendedWaitMs: action === 'end_turn' ? 0 : holdWaitMs,
    probability: action === 'end_turn' ? Math.max(0.88, vapEndProb) : 0.25,
    recordedAt: Date.now(),
  });
  return true;
}

function handleBridgeFinalCommit(sessionId: string, transcript: string, nowMs: number): void {
  resolveSpeculativeSonicCommit(sessionId, transcript, nowMs);
  const savedMs = commitSpeculativeVap(sessionId, transcript, nowMs);
  if (savedMs <= 0) return;
  const hits = getSpeculativeVapSnapshot(sessionId)?.hits ?? 0;
  log.debug({ sessionId, savedMs, hits }, 'PREEMPTIVE_VAP_COMMIT');
}

interface BridgeRuntime extends DelayController {
  readonly epSession: EndpointingSessionLike;
  readonly sessionId: string;
  readonly env: Env;
  hintAppliedThisTurn: boolean;
  detached: boolean;
  turnEpoch: number;
}

function createDelayController(
  epSession: EndpointingSessionLike,
  baselineMinDelayMs: number
): DelayController {
  let lastApplied: number | null = null;
  const setDelay = (minDelay: number): void => {
    try { epSession.updateOptions?.({ turnHandling: { endpointing: { minDelay } } }); } catch { /* teardown */ } // prettier-ignore
  };
  return {
    applyDelay(minDelay: number): void {
      if (lastApplied === minDelay) return;
      setDelay(minDelay);
      lastApplied = minDelay;
    },
    applyDetailBaseline(): void {
      setDelay(baselineMinDelayMs);
      lastApplied = baselineMinDelayMs;
    },
    restoreBaseline(): void {
      if (lastApplied === null) return;
      if (lastApplied !== baselineMinDelayMs) setDelay(baselineMinDelayMs);
      lastApplied = null;
    },
  };
}

function clearSpeculativeBridgeState(rt: BridgeRuntime): void {
  resetSpeculativeSonicTurn(rt.sessionId, false);
  if (rt.hintAppliedThisTurn && flagOn('SONIC_CLAUSE_STREAM_FLUSH', rt.env)) updatePauseHoldEotHint(rt.sessionId, null); // prettier-ignore
  rt.hintAppliedThisTurn = false;
}

function handleDetailRequestGuard(
  rt: BridgeRuntime,
  tracker: PreemptiveSubsecondTracker,
  transcript: string,
  nowMs: number
): void {
  if (!callerRequestedDetail(transcript)) return;
  tracker.clearTighten();
  clearSpeculativeBridgeState(rt);
  if (!agentAudible(rt.epSession) && !isSmartTurnHoldActive(rt.sessionId, nowMs)) rt.applyDetailBaseline(); // prettier-ignore
}

interface ApplyEvalCtx {
  readonly transcript: string;
  readonly isFinal: boolean;
  readonly rust: RustTurnState;
  readonly nowMs: number;
  readonly fromVadEnd: boolean;
  readonly callerSpeaking: boolean;
}
interface BridgeCallbacks {
  readonly getRustTurnState: () => RustTurnState;
  readonly now: () => number;
  readonly onEval?: (ev: InterimBridgeEvaluation, snap: InterimBridgeSnapshot) => void;
}

function applyEvaluationResult(
  rt: BridgeRuntime,
  res: InterimBridgeEvaluation,
  ctx: ApplyEvalCtx
): void {
  if (res.appliedMinDelayMs === null) return;
  // Never tighten while caller is actively mid-utterance (prevents splitting multi-sentence requests),
  // and never clobber an active Smart-Turn 1,200-2,100 ms setup/story hold with a shorter delay.
  if (res.action === 'pre_tighten' && ctx.callerSpeaking && !ctx.isFinal) return;
  if (isSmartTurnHoldActive(rt.sessionId, ctx.nowMs)) return;
  rt.applyDelay(res.appliedMinDelayMs);
  if (res.action === 'pre_tighten') {
    if (!ctx.isFinal) armSpeculativeSonicTurn(rt.sessionId, ctx.transcript, ctx.nowMs, rt.env);
    queueSessionPreSpeechBreath(rt.sessionId);
    if (syncPauseHoldForAction(rt.sessionId, 'end_turn', ctx.rust.vapEndProb, rt.env)) {
      rt.hintAppliedThisTurn = true;
      if (ctx.fromVadEnd && pauseHoldHolding(rt.sessionId)) {
        const epoch = rt.turnEpoch;
        void Promise.resolve().then(() => {
          if (rt.detached || rt.turnEpoch !== epoch || agentAudible(rt.epSession)) return;
          syncPauseHoldForAction(rt.sessionId, 'end_turn', ctx.rust.vapEndProb, rt.env);
        });
      }
    }
  } else if (res.action === 'hold_for_tag') {
    const waitMs = Math.max(650, res.appliedMinDelayMs);
    if (syncPauseHoldForAction(rt.sessionId, 'hold_turn', ctx.rust.vapEndProb, rt.env, waitMs)) rt.hintAppliedThisTurn = true; // prettier-ignore
  } else if (res.action === 'restore_base') {
    clearSpeculativeBridgeState(rt);
  }
  log.debug({ sessionId: rt.sessionId, action: res.action, reason: res.reason }, 'PREEMPTIVE_SUBSECOND_STEP'); // prettier-ignore
}

function createBridgeListeners(
  rt: BridgeRuntime,
  tracker: PreemptiveSubsecondTracker,
  cb: BridgeCallbacks
): BridgeListeners {
  const st = { transcript: '', isFinal: false, speaking: false, quiet: false };

  const evaluateAndApply = (ctx: Omit<ApplyEvalCtx, 'callerSpeaking'>): void => {
    const res = tracker.evaluateInterim({
      transcript: ctx.transcript,
      isFinal: ctx.isFinal,
      nowMs: ctx.nowMs,
      hasTrailingInhale: ctx.rust.hasTrailingInhale,
      vapEndProb: ctx.rust.vapEndProb,
      agentSpeaking: agentAudible(rt.epSession),
      callerSpeaking: st.speaking,
      vadEnded: ctx.fromVadEnd || st.quiet,
    });
    cb.onEval?.(res, tracker.snapshot());
    applyEvaluationResult(rt, res, { ...ctx, callerSpeaking: st.speaking });
  };

  const onTranscript = (ev: unknown): void => {
    if (rt.detached) return;
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (typeof rec?.transcript !== 'string') return;
    const nowMs = cb.now();
    const rust = cb.getRustTurnState();
    const isFinal = rec.isFinal === true;
    st.transcript = rec.transcript;
    st.isFinal = isFinal;
    handleDetailRequestGuard(rt, tracker, rec.transcript, nowMs);
    if (!isFinal) {
      observeSpeculativeVap(rt.sessionId, {
        endOfTurnProb: rust.vapEndProb,
        interimTranscript: rec.transcript,
        nowMs,
      });
    } else {
      handleBridgeFinalCommit(rt.sessionId, rec.transcript, nowMs);
    }
    evaluateAndApply({ transcript: rec.transcript, isFinal, rust, nowMs, fromVadEnd: false });
  };

  const onUserState = (ev: unknown): void => {
    if (rt.detached) return;
    const newState = (ev as { newState?: string } | undefined)?.newState;
    if (newState === 'speaking') {
      st.speaking = true;
      st.quiet = false;
      rt.turnEpoch += 1;
      return;
    }
    if (newState !== 'listening') return;
    st.speaking = false;
    st.quiet = true;
    if (!st.transcript || agentAudible(rt.epSession)) return;
    evaluateAndApply({
      transcript: st.transcript,
      isFinal: st.isFinal,
      rust: cb.getRustTurnState(),
      nowMs: cb.now(),
      fromVadEnd: true,
    });
  };

  const onAgentState = (ev: unknown): void => {
    if (rt.detached || (ev as { newState?: string } | undefined)?.newState !== 'speaking') return;
    rt.turnEpoch += 1;
    Object.assign(st, { transcript: '', isFinal: false, speaking: false, quiet: false });
    rt.hintAppliedThisTurn = false;
    tracker.resetTurn();
    rt.restoreBaseline();
  };

  return { onTranscript, onUserState, onAgentState };
}

/** Install the sub-second preemptive bridge on a live session (zero chatCtx mutation). */
export function installPreemptiveSubsecondBridge(
  input: LiveCallBehaviorsInput,
  getRustTurnState: () => RustTurnState,
  env: Env = process.env,
  opts?: {
    readonly now?: () => number;
    readonly onEval?: (ev: InterimBridgeEvaluation, snap: InterimBridgeSnapshot) => void;
  }
): (() => void) | null {
  if (!flagOn('PREEMPTIVE_SUBSECOND_BRIDGE', env)) return null;
  const { session, sessionId, sessionWithEvents, sessionEventHandlers } = input;
  const epSession: EndpointingSessionLike = session;
  const baselineMinDelayMs = resolveBaselineMinDelayMs(epSession, env);
  const tracker = new PreemptiveSubsecondTracker(baselineMinDelayMs);
  const rt: BridgeRuntime = {
    epSession,
    sessionId,
    env,
    ...createDelayController(epSession, baselineMinDelayMs),
    hintAppliedThisTurn: false,
    detached: false,
    turnEpoch: 0,
  };
  const { onTranscript, onUserState, onAgentState } = createBridgeListeners(rt, tracker, {
    getRustTurnState,
    now: opts?.now ?? Date.now,
    onEval: opts?.onEval,
  });
  const bindings = [
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'user_state_changed', handler: onUserState },
    { event: 'agent_state_changed', handler: onAgentState },
  ] as const;
  for (const b of bindings) {
    sessionWithEvents.on?.(b.event, b.handler);
    sessionEventHandlers.push(b);
  }
  return () => {
    rt.detached = true;
    rt.turnEpoch += 1;
    tracker.resetTurn();
    resetSpeculativeSonicTurn(sessionId, true);
  };
}
