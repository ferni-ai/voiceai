/**
 * Session wiring for Wave 8 turn-taking experiments:
 * LIVEKIT_EOT_V1_1, FULL_DUPLEX_OVERLAP_ARBITER, and TASTE2_BOUNDARY_TRUNCATION.
 * All three are off by default; when off, zero listeners or ledgers are attached.
 *
 * @module agents/multi-agent/turn-taking-wiring
 */

import type { Env } from '../../config/env-flag.js';
import { updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import {
  attachDeliveredBoundaryLedger,
  classifyOverlap,
  createDeliveredBoundaryLedger,
  createLiveKitEotPredictor,
  createMultimodalEotEvaluator,
  fullDuplexOverlapArbiterOn,
  getDeliveredBoundaryLedger,
  getSessionBoundaryLedger,
  livekitEotV11On,
  taste2BoundaryTruncationOn,
  type EotDecision,
  type LiveKitEotPredictionSnapshot,
  type MultimodalEotPredictor,
  type OverlapArbiterDecision,
  type OverlapSignal,
} from '../../speech/turn-taking/index.js';
import { registerLocalEotRunner } from '../shared/turn-patience.js';
import { computeHardFlushDeliveredMs } from './direct-rust-webrtc-output.js';
import { chainAudioSource, findResumeBuffer, type Queued } from './resume-buffer.js';
import {
  getSessionEndpointingActuator,
  getSessionHumanAudioPlane,
} from './self-voice-gate/session-gate.js';
import { isSmartTurnHoldActive } from './smart-turn-vad-eot.js';
import { setMultimodalEotHoldHint } from './unfinished-turn.js';

const VAD_HANGOVER_MS = 350;
const finiteTs = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

export function overlapArbiterForSession(
  sessionId: string,
  env: Env = process.env,
  session?: object
): ((signal: OverlapSignal) => OverlapArbiterDecision) | undefined {
  if (!fullDuplexOverlapArbiterOn(env)) return undefined;
  return (signal) => {
    const plane = session ? getSessionHumanAudioPlane(session) : undefined;
    if (plane) return plane.arbitrateOverlap({ ...signal, sessionId });
    return classifyOverlap({ ...signal, sessionId });
  };
}

export function overlapHoldFloorForSession(
  session: object,
  env: Env = process.env
): ((decision: OverlapArbiterDecision) => void) | undefined {
  if (!fullDuplexOverlapArbiterOn(env)) return undefined;
  return (decision) => {
    if (decision.shouldInterrupt || decision.classification === 'genuine_interrupt') return;
    const audio = (
      session as { output?: { audio?: import('@livekit/agents').voice.AudioOutput | null } }
    ).output?.audio;
    findResumeBuffer(audio)?.holdFloorForOverlap(decision.classification);
  };
}

export function boundaryRecorderForSession(
  session: object,
  sessionId: string,
  env: Env = process.env
): (() => void) | undefined {
  if (!taste2BoundaryTruncationOn(env)) return undefined;
  return () => {
    const ledger = getDeliveredBoundaryLedger(session) ?? getSessionBoundaryLedger(sessionId);
    const replyId = ledger?.latestReplyId();
    if (!ledger || !replyId) return;
    const audio = (
      session as { output?: { audio?: import('@livekit/agents').voice.AudioOutput | null } }
    ).output?.audio;
    const resumeDelivered = findResumeBuffer(audio)?.deliveredPlaybackMs();
    const deliveredMs =
      resumeDelivered !== undefined
        ? resumeDelivered
        : computeHardFlushDeliveredMs(
            ledger.emittedPlaybackMs(replyId) ?? 0,
            chainAudioSource((audio ?? undefined) as Queued | undefined)?.queuedDuration ?? 0
          );
    ledger.recordInterruptBoundary(replyId, deliveredMs);
  };
}

interface EotSessionTiming {
  latestAudioEot?: LiveKitEotPredictionSnapshot;
  callerSpeaking: boolean;
  speechStartedAt?: number;
  speechEndedAt?: number;
  lastTokenAt?: number;
  lastTranscript: string;
  lastEvaluated: string;
  evalSeq: number;
}

const elapsedSilenceMs = (st: EotSessionTiming, now: () => number): number => {
  const ts = now();
  if (st.speechEndedAt !== undefined && !st.callerSpeaking)
    return Math.max(0, Math.round(ts - st.speechEndedAt));
  if (st.callerSpeaking) return 0;
  return st.lastTokenAt !== undefined ? Math.max(0, Math.round(ts - st.lastTokenAt)) : 0;
};

export interface TurnTakingExperimentOptions {
  readonly session: object;
  readonly sessionWithEvents: {
    on?: (event: string, handler: (...args: unknown[]) => void) => void;
  };
  readonly sessionEventHandlers: Array<{ event: string; handler: (...args: unknown[]) => void }>;
  readonly cleanupFunctions: Array<() => void>;
  readonly sessionId: string;
  readonly phone?: boolean;
  readonly primaryPredictor?: MultimodalEotPredictor;
  readonly now?: () => number;
  readonly onEotDecision?: (decision: EotDecision) => void;
}

function dispatchAcousticEot(session: object, textEotProb: number, canApply: () => boolean): void {
  const plane = getSessionHumanAudioPlane(session);
  if (!plane) return;
  const applyAcoustic = (
    acoustic: ReturnType<NonNullable<typeof plane>['evaluateEndOfTurn']>
  ): void => {
    if (!canApply()) return;
    getSessionEndpointingActuator(session)?.onAcousticEot(acoustic);
  };
  if (typeof plane.evaluateEndOfTurnAsync === 'function') {
    void plane
      .evaluateEndOfTurnAsync({ textEotProb })
      .then(applyAcoustic)
      .catch(() => undefined);
    return;
  }
  applyAcoustic(plane.evaluateEndOfTurn({ textEotProb }));
}

function buildEotHandlers(
  opts: TurnTakingExperimentOptions,
  unlabel: (t: string) => string,
  st: EotSessionTiming,
  eot: ReturnType<typeof createMultimodalEotEvaluator>,
  now: () => number
): Array<{ event: string; handler: (...args: unknown[]) => void }> {
  const channel: 'web' | 'sip' = opts.phone ? 'sip' : 'web';
  const evaluateTurn = (transcript: string, runAcoustic: boolean): void => {
    const clean = transcript.trim();
    if (!clean) return;
    const voicedMs =
      st.speechStartedAt !== undefined
        ? Math.max(0, Math.round((st.speechEndedAt ?? now()) - st.speechStartedAt))
        : undefined;
    const seq = ++st.evalSeq;
    st.lastEvaluated = clean;
    void eot
      .evaluate({
        priorAgentUtterance: eot.getPriorAgentUtterance(),
        callerTranscript: clean,
        silenceMs: elapsedSilenceMs(st, now),
        channel,
        ...(voicedMs !== undefined && { waveformHints: { voicedMs } }),
        sessionId: opts.sessionId,
      })
      .then((d) => {
        if (seq !== st.evalSeq) return;
        const recordedAt = Date.now();
        setMultimodalEotHoldHint(opts.session, { transcript: clean, action: d.action, recommendedWaitMs: d.recommendedWaitMs, recordedAt }); // prettier-ignore
        updatePauseHoldEotHint(opts.sessionId, { action: d.action, recommendedWaitMs: d.recommendedWaitMs, probability: d.probability, recordedAt }); // prettier-ignore
        if (runAcoustic) {
          dispatchAcousticEot(
            opts.session,
            d.probability,
            () => seq === st.evalSeq && !isSmartTurnHoldActive(opts.sessionId)
          );
        }
        opts.onEotDecision?.(d);
      })
      .catch(() => undefined);
  };
  const onItem = (ev: unknown): void => {
    const item = (ev as { item?: { role?: string; textContent?: string } })?.item;
    if (item?.role === 'assistant' && item.textContent)
      eot.setPriorAgentUtterance(item.textContent);
  };
  const onEotPred = (ev: unknown): void => {
    const p = (ev ?? {}) as { probability?: unknown; threshold?: unknown; createdAt?: unknown };
    const prob = finiteTs(p.probability);
    if (prob === undefined) return;
    const thr = finiteTs(p.threshold);
    st.latestAudioEot = {
      probability: prob,
      createdAt: finiteTs(p.createdAt) ?? now(),
      ...(thr !== undefined && { threshold: thr }),
    };
  };
  const onMetrics = (ev: unknown): void => {
    const m = (ev as { metrics?: { type?: string; lastSpeakingTimeMs?: unknown } })?.metrics;
    const at = finiteTs(m?.lastSpeakingTimeMs);
    if (m?.type === 'eou_metrics' && at !== undefined && at > 0) st.speechEndedAt = at;
  };
  const onUser = (ev: unknown): void => {
    const raw = (ev ?? {}) as { newState?: string; speechTimestamp?: unknown; createdAt?: unknown };
    const [speechTs, createdTs, ts] = [finiteTs(raw.speechTimestamp), finiteTs(raw.createdAt), now()]; // prettier-ignore
    if (raw.newState === 'speaking') {
      [st.callerSpeaking, st.speechStartedAt, st.speechEndedAt] = [true, speechTs ?? createdTs ?? ts, undefined]; // prettier-ignore
      return;
    }
    const wasSpeaking = st.callerSpeaking;
    st.callerSpeaking = false;
    st.speechEndedAt = speechTs ?? (createdTs !== undefined ? Math.max(0, createdTs - VAD_HANGOVER_MS) : ts); // prettier-ignore
    if (wasSpeaking && st.lastTranscript) evaluateTurn(st.lastTranscript, true);
  };
  const onAgent = (ev: unknown): void => {
    if ((ev as { newState?: string })?.newState !== 'speaking') return;
    Object.assign(st, { lastTranscript: '', lastEvaluated: '', speechStartedAt: undefined, speechEndedAt: undefined, lastTokenAt: undefined }); // prettier-ignore
    st.evalSeq += 1;
    setMultimodalEotHoldHint(opts.session, null);
  };
  const onTranscript = (ev: unknown): void => {
    const t = (ev as { transcript?: string; isFinal?: boolean }) ?? {};
    const clean = t.transcript ? unlabel(t.transcript).trim() : '';
    if (!clean) return;
    const changed = clean !== st.lastTranscript;
    st.lastTranscript = clean;
    if (t.isFinal || changed || clean !== st.lastEvaluated) {
      evaluateTurn(clean, Boolean(t.isFinal) || !st.callerSpeaking);
    }
    if (changed) st.lastTokenAt = now();
  };
  return [
    { event: 'conversation_item_added', handler: onItem },
    { event: 'eot_prediction', handler: onEotPred },
    { event: 'metrics_collected', handler: onMetrics },
    { event: 'user_state_changed', handler: onUser },
    { event: 'agent_state_changed', handler: onAgent },
    { event: 'user_input_transcribed', handler: onTranscript },
  ];
}

export function installTurnTakingExperiments(
  opts: TurnTakingExperimentOptions,
  unlabel: (t: string) => string,
  env: Env = process.env
): void {
  if (taste2BoundaryTruncationOn(env)) {
    opts.cleanupFunctions.push(
      attachDeliveredBoundaryLedger(opts.session, opts.sessionId, createDeliveredBoundaryLedger(), env) // prettier-ignore
    );
  }
  if (!livekitEotV11On(env) || !opts.sessionWithEvents.on) return;
  const now = opts.now ?? Date.now;
  const st: EotSessionTiming = { callerSpeaking: false, lastTranscript: '', lastEvaluated: '', evalSeq: 0 }; // prettier-ignore
  const primaryPredictor =
    opts.primaryPredictor ??
    createLiveKitEotPredictor({ ensureLocalRunner: registerLocalEotRunner, latestEotPrediction: () => st.latestAudioEot, now }); // prettier-ignore
  const eot = createMultimodalEotEvaluator({ primaryPredictor });
  const handlers = buildEotHandlers(opts, unlabel, st, eot, now);
  for (const { event, handler } of handlers) opts.sessionWithEvents.on(event, handler);
  opts.sessionEventHandlers.push(...handlers);
  opts.cleanupFunctions.push(() => {
    st.evalSeq += 1;
    setMultimodalEotHoldHint(opts.session, null);
    updatePauseHoldEotHint(opts.sessionId, null);
  });
}
