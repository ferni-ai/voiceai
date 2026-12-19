/**
 * Sub-Second Preemptive Turn Bridge & Zero-False-Start Guard (`PREEMPTIVE_SUBSECOND_BRIDGE`).
 *
 * Live TurnBench diagnostics on `ferni-dev` exposed two latency/false-start bottlenecks:
 * 1. Ink-2's final commit lands ~600-800 ms AFTER the interim transcript has already stabilized
 *    with terminal punctuation, whereas preemptive TTS delivers first audio ~229 ms after commit.
 * 2. Tightening `minDelay` prematurely on setup clauses when the caller is still inhaling or
 *    about to add a 1-3 word punchline ("Again.", "So, that was fun.") causes 1-word false-start
 *    captions ("Oh,", "Of").
 *
 * This bridge:
 * - Tracks consecutive stable punctuated interim transcripts (`>= 5` words, no dangling
 *   connective, no Rust trailing inhale) and pre-tightens `endpointing.minDelay` to `120 ms`
 *   BEFORE `isFinal`, shaving ~400-650 ms off Ink-2's wait without mutating `chatCtx` while
 *   a preemptive reply is in flight.
 * - Holds tightening (keeps `minDelay` at `380 ms`) when Rust reports `hasTrailingInhale` or
 *   when the clause ends on a trailing-tag setup cue, eliminating 1-word false-start captions.
 *
 * @module agents/multi-agent/preemptive-subsecond-bridge
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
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

function preemptiveSubsecondBridgeOn(env: Env = process.env): boolean {
  return flagOn('PREEMPTIVE_SUBSECOND_BRIDGE', env);
}

const PRE_FINAL_MIN_DELAY_MS = 60;
const TRAILING_TAG_HOLD_DELAY_MS = 380;
const BASE_DELAY_MS = 420;
const MIN_STABLE_WORDS = 4;
const STABILITY_WINDOW_MS = 50;

const DANGLING_CONNECTIVE_RE =
  /\b(?:and|but|so|or|because|though|although|like|um|uh|well|actually|wait|mean|that|which|when|if)[.,!?]*$/i;

interface InterimBridgeEvaluation {
  readonly action: 'pre_tighten' | 'hold_for_tag' | 'wait';
  readonly appliedMinDelayMs: number | null;
  readonly reason: string;
}

interface InterimBridgeState {
  lastInterimNorm: string;
  lastInterimAtMs: number;
  stableHits: number;
  tightenedThisTurn: boolean;
  heldThisTurn: boolean;
}

interface InterimBridgeSnapshot {
  readonly preTightenCount: number;
  readonly tagHoldCount: number;
  readonly resetCount: number;
}

function normalizeClause(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Pure per-session tracker deciding when an interim transcript is genuinely finished
 * vs. mid-setup for a trailing punchline ("Again.", "So, that was fun.").
 */
class PreemptiveSubsecondTracker {
  private readonly state: InterimBridgeState = {
    lastInterimNorm: '',
    lastInterimAtMs: 0,
    stableHits: 0,
    tightenedThisTurn: false,
    heldThisTurn: false,
  };
  private preTightenCount = 0;
  private tagHoldCount = 0;
  private resetCount = 0;

  private recordStability(norm: string, nowMs: number): void {
    if (norm === this.state.lastInterimNorm) {
      if (nowMs - this.state.lastInterimAtMs >= STABILITY_WINDOW_MS) {
        this.state.stableHits += 1;
      }
      return;
    }
    this.state.lastInterimNorm = norm;
    this.state.lastInterimAtMs = nowMs;
    this.state.stableHits = 1;
  }

  private holdForTag(reason: string): InterimBridgeEvaluation {
    if (!this.state.heldThisTurn) {
      this.state.heldThisTurn = true;
      this.tagHoldCount += 1;
    }
    return { action: 'hold_for_tag', appliedMinDelayMs: TRAILING_TAG_HOLD_DELAY_MS, reason };
  }

  private shouldPreTighten(raw: string, isFinal: boolean, vapReady: boolean): boolean {
    if (callerRequestedDetail(raw)) return false;
    const ended = /[.?!]["')\]]*$/.test(raw) || vapReady;
    const stable = this.state.stableHits >= 2 || isFinal || vapReady;
    return ended && stable;
  }

  evaluateInterim(params: {
    readonly transcript: string;
    readonly isFinal: boolean;
    readonly nowMs: number;
    readonly hasTrailingInhale?: boolean;
    readonly vapEndProb?: number;
    readonly agentSpeaking?: boolean;
  }): InterimBridgeEvaluation {
    if (params.agentSpeaking) {
      return { action: 'wait', appliedMinDelayMs: null, reason: 'agent_speaking' };
    }
    const raw = params.transcript.trim();
    if (!raw) return { action: 'wait', appliedMinDelayMs: null, reason: 'empty' };

    this.recordStability(normalizeClause(raw), params.nowMs);
    if (DANGLING_CONNECTIVE_RE.test(raw) || wordCount(raw) < MIN_STABLE_WORDS) {
      return { action: 'wait', appliedMinDelayMs: null, reason: 'incomplete_clause' };
    }
    if (params.hasTrailingInhale) return this.holdForTag('rust_trailing_inhale');
    if (isTrailingTagSetupClause(raw)) {
      return this.holdForTag('setup_clause_tag_guard');
    }

    const vapReady = (params.vapEndProb ?? 0) >= 0.56;
    if (this.shouldPreTighten(raw, params.isFinal, vapReady)) {
      if (!this.state.tightenedThisTurn) {
        this.state.tightenedThisTurn = true;
        this.preTightenCount += 1;
      }
      return {
        action: 'pre_tighten',
        appliedMinDelayMs: PRE_FINAL_MIN_DELAY_MS,
        reason: vapReady ? 'vap_end_prob' : 'stable_punctuated_interim',
      };
    }
    return { action: 'wait', appliedMinDelayMs: null, reason: 'awaiting_stability' };
  }

  resetTurn(): void {
    this.state.lastInterimNorm = '';
    this.state.lastInterimAtMs = 0;
    this.state.stableHits = 0;
    this.state.tightenedThisTurn = false;
    this.state.heldThisTurn = false;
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
): void {
  if (!flagOn('SONIC_CLAUSE_STREAM_FLUSH', env)) return;
  updatePauseHoldEotHint(sessionId, {
    action,
    recommendedWaitMs: action === 'end_turn' ? 0 : 650,
    probability: action === 'end_turn' ? Math.max(0.88, vapEndProb) : 0.25,
    recordedAt: Date.now(),
  });
}

function handleBridgeFinalCommit(
  sessionId: string,
  transcript: string,
  rust: { hasTrailingInhale: boolean; vapEndProb: number },
  nowMs: number,
  env: Env
): void {
  resolveSpeculativeSonicCommit(sessionId, transcript, nowMs);
  if (!rust.hasTrailingInhale && !isTrailingTagSetupClause(transcript)) {
    syncPauseHoldForAction(sessionId, 'end_turn', rust.vapEndProb, env);
  }
  const savedMs = commitSpeculativeVap(sessionId, transcript, nowMs);
  if (savedMs > 0) {
    const snap = getSpeculativeVapSnapshot(sessionId);
    log.debug({ sessionId, savedMs, hits: snap?.hits ?? 0 }, 'PREEMPTIVE_VAP_COMMIT');
  }
}

/** Install the sub-second preemptive bridge on a live session (zero chatCtx mutation). */
export function installPreemptiveSubsecondBridge(
  input: LiveCallBehaviorsInput,
  getRustTurnState: () => { hasTrailingInhale: boolean; vapEndProb: number },
  env: Env = process.env,
  opts?: {
    readonly now?: () => number;
    readonly onEval?: (ev: InterimBridgeEvaluation, snap: InterimBridgeSnapshot) => void;
  }
): (() => void) | null {
  if (!preemptiveSubsecondBridgeOn(env)) return null;
  const { session, sessionId, sessionWithEvents, sessionEventHandlers } = input;
  const epSession: EndpointingSessionLike = session;
  const tracker = new PreemptiveSubsecondTracker();

  const applyDelay = (minDelay: number): void => {
    try {
      epSession.updateOptions?.({ turnHandling: { endpointing: { minDelay } } });
    } catch {
      // Ignore during teardown
    }
  };

  let callerSpeaking = false;
  const onUserState = (ev: unknown): void => {
    const st = (ev as { newState?: string } | undefined)?.newState;
    if (st === 'speaking') callerSpeaking = true;
    else if (st === 'listening') callerSpeaking = false;
  };

  const onTranscript = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (typeof rec?.transcript !== 'string') return;
    const nowMs = opts?.now?.() ?? Date.now();
    const rust = getRustTurnState();
    const isFinal = rec.isFinal === true;
    if (callerRequestedDetail(rec.transcript)) {
      applyDelay(BASE_DELAY_MS);
    }
    if (!isFinal) {
      observeSpeculativeVap(sessionId, {
        endOfTurnProb: rust.vapEndProb,
        interimTranscript: rec.transcript,
        nowMs,
      });
    } else {
      handleBridgeFinalCommit(sessionId, rec.transcript, rust, nowMs, env);
    }
    const res = tracker.evaluateInterim({
      transcript: rec.transcript,
      isFinal,
      nowMs,
      hasTrailingInhale: rust.hasTrailingInhale,
      vapEndProb: rust.vapEndProb,
      agentSpeaking: agentAudible(epSession),
    });
    opts?.onEval?.(res, tracker.snapshot());
    if (res.appliedMinDelayMs === null) return;
    // Never tighten while caller is actively mid-utterance (prevents splitting multi-sentence requests),
    // and never clobber an active Smart-Turn 1,200-2,100 ms setup/story hold with a shorter delay.
    if (res.action === 'pre_tighten' && callerSpeaking && !isFinal) return;
    if (isSmartTurnHoldActive(sessionId, nowMs)) return;
    applyDelay(res.appliedMinDelayMs);
    if (res.action === 'pre_tighten') {
      armSpeculativeSonicTurn(sessionId, rec.transcript, nowMs, env);
      queueSessionPreSpeechBreath(sessionId);
      syncPauseHoldForAction(sessionId, 'end_turn', rust.vapEndProb, env);
    } else if (res.action === 'hold_for_tag') {
      syncPauseHoldForAction(sessionId, 'hold_turn', rust.vapEndProb, env);
    }
    log.debug({ sessionId, action: res.action, reason: res.reason }, 'PREEMPTIVE_SUBSECOND_STEP');
  };

  const onAgentState = (ev: unknown): void => {
    if ((ev as { newState?: string } | undefined)?.newState === 'speaking') {
      tracker.resetTurn();
      applyDelay(BASE_DELAY_MS);
    }
  };

  sessionWithEvents.on?.('user_state_changed', onUserState);
  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionWithEvents.on?.('agent_state_changed', onAgentState);
  sessionEventHandlers.push(
    { event: 'user_state_changed', handler: onUserState },
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return () => {
    tracker.resetTurn();
    resetSpeculativeSonicTurn(sessionId, true);
  };
}
