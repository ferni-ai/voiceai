/**
 * Sub-Second Preemptive Turn Bridge & Zero-False-Start Guard (`PREEMPTIVE_SUBSECOND_BRIDGE`).
 *
 * Captures the session's initial `endpointing.minDelay` baseline (never inflating to 420/450 ms on
 * `speaking`), pre-tightens to `min(60 ms, baseline)` on complete punctuated non-setup statements
 * once stable (`>= 70 ms`), VAP-ready (`>= 0.62`), VAD-ended (`user_state_changed: 'listening'`),
 * or finalized, restores baseline on mid-turn continuation, and strictly holds trailing-tag setup
 * clauses (`isTrailingTagSetupClause`) on BOTH interims and mid-story finals (`380 ms` + `650 ms`
 * `PAUSE_HOLD`) until a complete (`>= 3` word) sentence-final punchline arrives.
 *
 * @module agents/multi-agent/preemptive-subsecond-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { pauseHoldHolding, updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { endpointingDelays } from '../shared/turn-patience.js';
import { queueSessionPreSpeechBreath } from './duplex-living-dsp.js';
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
import { callerRequestedDetail, isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import type { EndpointingSessionLike } from './speculative-turn-actuator.js';

const log = createLogger({ module: 'PreemptiveSubsecondBridge' });
const PRE_FINAL_MIN_DELAY_MS = 60;
const TRAILING_TAG_HOLD_DELAY_MS = 380;
const MIN_STABLE_WORDS = 4;
const MIN_POST_HOLD_PUNCHLINE_WORDS = 3;
const STABILITY_WINDOW_MS = 70;
const VAP_READY_PROB = 0.62;
const TERMINAL_PUNCT_RE = /[.?!]["')\]]*$/;
const DANGLING_CONNECTIVE_RE =
  /\b(?:and|but|so|or|because|though|although|like|um|uh|well|actually|wait|mean|that|which|when|if)[.,!?]*$/i;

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

const normalizeClause = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();
const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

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
  private readonly baselineMinDelayMs: number;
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

  constructor(baselineMinDelayMs: number) {
    this.baselineMinDelayMs = baselineMinDelayMs;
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

  private holdForTag(reason: string, norm: string): InterimBridgeEvaluation {
    if (!this.heldThisTurn) {
      this.heldThisTurn = true;
      this.tagHoldCount += 1;
    }
    this.heldClauseNorm = norm;
    this.tightenedThisTurn = false;
    this.tightenedClauseNorm = '';
    return { action: 'hold_for_tag', appliedMinDelayMs: this.tagHoldMinDelayMs, reason };
  }

  private isPostHoldPunchline(
    raw: string,
    norm: string,
    hasTerminalPunct: boolean,
    isDangling: boolean
  ): boolean {
    return (
      this.heldThisTurn &&
      norm !== this.heldClauseNorm &&
      hasTerminalPunct &&
      !isDangling &&
      !isTrailingTagSetupClause(raw) &&
      wordCount(raw) >= MIN_POST_HOLD_PUNCHLINE_WORDS
    );
  }

  private shouldPreTighten(
    raw: string,
    isFinal: boolean,
    vapReady: boolean,
    vadEnded: boolean
  ): boolean {
    if (callerRequestedDetail(raw)) return false;
    const ended = TERMINAL_PUNCT_RE.test(raw) || vapReady;
    const stable = this.stableHits >= 2 || isFinal || vapReady || vadEnded;
    return ended && stable;
  }

  private preTighten(norm: string, reason: string): InterimBridgeEvaluation {
    if (!this.tightenedThisTurn) {
      this.tightenedThisTurn = true;
      this.preTightenCount += 1;
    }
    this.tightenedClauseNorm = norm;
    return { action: 'pre_tighten', appliedMinDelayMs: this.tightenedMinDelayMs, reason };
  }

  private isContinuation(norm: string, hasTerminalPunct: boolean, isDangling: boolean): boolean {
    return (
      this.tightenedThisTurn &&
      norm !== this.tightenedClauseNorm &&
      (!hasTerminalPunct || isDangling)
    );
  }

  private preTightenReason(postHold: boolean, vapReady: boolean, vadEnded: boolean): string {
    if (postHold) return 'post_hold_punchline';
    if (vapReady) return 'vap_end_prob';
    return vadEnded ? 'vad_ended_punctuated_clause' : 'stable_punctuated_interim';
  }

  evaluateInterim(params: {
    readonly transcript: string;
    readonly isFinal: boolean;
    readonly nowMs: number;
    readonly hasTrailingInhale?: boolean;
    readonly vapEndProb?: number;
    readonly agentSpeaking?: boolean;
    readonly vadEnded?: boolean;
  }): InterimBridgeEvaluation {
    if (params.agentSpeaking) {
      return { action: 'wait', appliedMinDelayMs: null, reason: 'agent_speaking' };
    }
    const raw = params.transcript.trim();
    if (!raw) return { action: 'wait', appliedMinDelayMs: null, reason: 'empty' };

    const norm = normalizeClause(raw);
    this.recordStability(norm, params.nowMs);
    const hasTerminalPunct = TERMINAL_PUNCT_RE.test(raw);
    const isDangling = DANGLING_CONNECTIVE_RE.test(raw);

    if (this.isContinuation(norm, hasTerminalPunct, isDangling)) {
      this.tightenedThisTurn = false;
      this.tightenedClauseNorm = '';
      return {
        action: 'restore_base',
        appliedMinDelayMs: this.baselineMinDelayMs,
        reason: 'continuation_after_tighten',
      };
    }

    const postHold = this.isPostHoldPunchline(raw, norm, hasTerminalPunct, isDangling);
    const minWords = postHold ? MIN_POST_HOLD_PUNCHLINE_WORDS : MIN_STABLE_WORDS;
    if (isDangling || wordCount(raw) < minWords) {
      return { action: 'wait', appliedMinDelayMs: null, reason: 'incomplete_clause' };
    }
    if (params.hasTrailingInhale) return this.holdForTag('rust_trailing_inhale', norm);
    if (isTrailingTagSetupClause(raw)) return this.holdForTag('setup_clause_tag_guard', norm);

    const vapReady = (params.vapEndProb ?? 0) >= VAP_READY_PROB;
    const vadEnded = params.vadEnded === true;
    if (this.shouldPreTighten(raw, params.isFinal, vapReady, vadEnded)) {
      return this.preTighten(norm, this.preTightenReason(postHold, vapReady, vadEnded));
    }
    return { action: 'wait', appliedMinDelayMs: null, reason: 'awaiting_stability' };
  }

  resetTurn(): void {
    this.lastInterimNorm = '';
    this.lastInterimAtMs = 0;
    this.stableHits = 0;
    this.tightenedThisTurn = false;
    this.tightenedClauseNorm = '';
    this.heldThisTurn = false;
    this.heldClauseNorm = '';
    this.resetCount += 1;
  }

  snapshot(): InterimBridgeSnapshot {
    return {
      preTightenCount: this.preTightenCount,
      tagHoldCount: this.tagHoldCount,
      resetCount: this.resetCount,
    };
  }
}

function syncPauseHoldForAction(
  sessionId: string,
  action: 'end_turn' | 'hold_turn',
  vapEndProb: number,
  env: Env
): boolean {
  if (!flagOn('SONIC_CLAUSE_STREAM_FLUSH', env)) return false;
  updatePauseHoldEotHint(sessionId, {
    action,
    recommendedWaitMs: action === 'end_turn' ? 0 : 650,
    probability: action === 'end_turn' ? Math.max(0.88, vapEndProb) : 0.25,
    recordedAt: Date.now(),
  });
  return true;
}

function handleBridgeFinalCommit(sessionId: string, transcript: string, nowMs: number): void {
  resolveSpeculativeSonicCommit(sessionId, transcript, nowMs);
  const savedMs = commitSpeculativeVap(sessionId, transcript, nowMs);
  if (savedMs > 0) {
    const snap = getSpeculativeVapSnapshot(sessionId);
    log.debug({ sessionId, savedMs, hits: snap?.hits ?? 0 }, 'PREEMPTIVE_VAP_COMMIT');
  }
}

interface BridgeRuntime {
  readonly epSession: EndpointingSessionLike;
  readonly sessionId: string;
  readonly env: Env;
  readonly applyDelay: (minDelay: number) => void;
  readonly restoreBaseline: () => void;
  hintAppliedThisTurn: boolean;
  detached: boolean;
  turnEpoch: number;
}

function createDelayController(
  epSession: EndpointingSessionLike,
  baselineMinDelayMs: number
): { readonly applyDelay: (minDelay: number) => void; readonly restoreBaseline: () => void } {
  let lastApplied: number | null = null;
  const setDelay = (minDelay: number): void => {
    try {
      epSession.updateOptions?.({ turnHandling: { endpointing: { minDelay } } });
    } catch {
      // Ignore during teardown
    }
  };
  return {
    applyDelay(minDelay: number): void {
      if (lastApplied === minDelay) return;
      setDelay(minDelay);
      lastApplied = minDelay;
    },
    restoreBaseline(): void {
      if (lastApplied === null) return;
      if (lastApplied !== baselineMinDelayMs) setDelay(baselineMinDelayMs);
      lastApplied = null;
    },
  };
}

function applyEvaluationResult(
  rt: BridgeRuntime,
  res: InterimBridgeEvaluation,
  ctx: {
    readonly transcript: string;
    readonly isFinal: boolean;
    readonly rust: RustTurnState;
    readonly nowMs: number;
    readonly fromVadEnd: boolean;
  }
): void {
  if (res.appliedMinDelayMs === null) return;
  if (res.action === 'pre_tighten' && isSmartTurnHoldActive(rt.sessionId, ctx.nowMs)) return;
  rt.applyDelay(res.appliedMinDelayMs);
  if (res.action === 'pre_tighten') {
    if (!ctx.isFinal) armSpeculativeSonicTurn(rt.sessionId, ctx.transcript, ctx.nowMs, rt.env);
    queueSessionPreSpeechBreath(rt.sessionId);
    if (syncPauseHoldForAction(rt.sessionId, 'end_turn', ctx.rust.vapEndProb, rt.env)) {
      rt.hintAppliedThisTurn = true;
      if (ctx.fromVadEnd && pauseHoldHolding(rt.sessionId)) {
        const epoch = rt.turnEpoch;
        void Promise.resolve().then(() => {
          if (rt.detached || rt.turnEpoch !== epoch || agentAudible(rt.epSession)) {
            return;
          }
          syncPauseHoldForAction(rt.sessionId, 'end_turn', ctx.rust.vapEndProb, rt.env);
        });
      }
    }
  } else if (res.action === 'hold_for_tag') {
    if (syncPauseHoldForAction(rt.sessionId, 'hold_turn', ctx.rust.vapEndProb, rt.env)) {
      rt.hintAppliedThisTurn = true;
    }
  } else if (res.action === 'restore_base') {
    resetSpeculativeSonicTurn(rt.sessionId, false);
    if (rt.hintAppliedThisTurn && flagOn('SONIC_CLAUSE_STREAM_FLUSH', rt.env)) {
      updatePauseHoldEotHint(rt.sessionId, null);
    }
    rt.hintAppliedThisTurn = false;
  }
  log.debug(
    { sessionId: rt.sessionId, action: res.action, reason: res.reason },
    'PREEMPTIVE_SUBSECOND_STEP'
  );
}

function createBridgeListeners(
  rt: BridgeRuntime,
  tracker: PreemptiveSubsecondTracker,
  cb: {
    readonly getRustTurnState: () => RustTurnState;
    readonly now: () => number;
    readonly onEval?: (ev: InterimBridgeEvaluation, snap: InterimBridgeSnapshot) => void;
  }
): {
  readonly onTranscript: (ev: unknown) => void;
  readonly onUserState: (ev: unknown) => void;
  readonly onAgentState: (ev: unknown) => void;
} {
  let latestTranscript = '';
  let latestIsFinal = false;
  let callerQuiet = false;

  const evaluateAndApply = (
    transcript: string,
    isFinal: boolean,
    rust: RustTurnState,
    nowMs: number,
    fromVadEnd: boolean
  ): void => {
    const res = tracker.evaluateInterim({
      transcript,
      isFinal,
      nowMs,
      hasTrailingInhale: rust.hasTrailingInhale,
      vapEndProb: rust.vapEndProb,
      agentSpeaking: agentAudible(rt.epSession),
      vadEnded: fromVadEnd || callerQuiet,
    });
    cb.onEval?.(res, tracker.snapshot());
    applyEvaluationResult(rt, res, { transcript, isFinal, rust, nowMs, fromVadEnd });
  };

  const onTranscript = (ev: unknown): void => {
    if (rt.detached) return;
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (typeof rec?.transcript !== 'string') return;
    const nowMs = cb.now();
    const rust = cb.getRustTurnState();
    const isFinal = rec.isFinal === true;
    latestTranscript = rec.transcript;
    latestIsFinal = isFinal;
    if (!isFinal) {
      observeSpeculativeVap(rt.sessionId, {
        endOfTurnProb: rust.vapEndProb,
        interimTranscript: rec.transcript,
        nowMs,
      });
    } else {
      handleBridgeFinalCommit(rt.sessionId, rec.transcript, nowMs);
    }
    evaluateAndApply(rec.transcript, isFinal, rust, nowMs, false);
  };

  const onUserState = (ev: unknown): void => {
    if (rt.detached) return;
    const newState = (ev as { newState?: string } | undefined)?.newState;
    if (newState === 'speaking') {
      callerQuiet = false;
      rt.turnEpoch += 1;
      return;
    }
    if (newState !== 'listening') return;
    callerQuiet = true;
    if (!latestTranscript || agentAudible(rt.epSession)) return;
    evaluateAndApply(latestTranscript, latestIsFinal, cb.getRustTurnState(), cb.now(), true);
  };

  const onAgentState = (ev: unknown): void => {
    if (rt.detached || (ev as { newState?: string } | undefined)?.newState !== 'speaking') return;
    rt.turnEpoch += 1;
    latestTranscript = '';
    latestIsFinal = false;
    callerQuiet = false;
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
  const { applyDelay, restoreBaseline } = createDelayController(epSession, baselineMinDelayMs);
  const rt: BridgeRuntime = {
    epSession,
    sessionId,
    env,
    applyDelay,
    restoreBaseline,
    hintAppliedThisTurn: false,
    detached: false,
    turnEpoch: 0,
  };
  const { onTranscript, onUserState, onAgentState } = createBridgeListeners(rt, tracker, {
    getRustTurnState,
    now: opts?.now ?? Date.now,
    onEval: opts?.onEval,
  });

  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionWithEvents.on?.('user_state_changed', onUserState);
  sessionWithEvents.on?.('agent_state_changed', onAgentState);
  sessionEventHandlers.push(
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'user_state_changed', handler: onUserState },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return () => {
    rt.detached = true;
    rt.turnEpoch += 1;
    tracker.resetTurn();
    resetSpeculativeSonicTurn(sessionId, true);
  };
}
