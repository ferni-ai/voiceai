/**
 * Sub-Second Full-Duplex Hardware Queue Flush & Explicit Interrupt Cue Fast-Path (`DUPLEX_FAST_YIELD`).
 *
 * Root-cause fix for live ~1.6 s barge-in stop latency:
 * LiveKit's `ParticipantAudioOutput` only runs `audioSource.clearQueue()` inside `pause()`
 * (`BARGE_IN_FAST_STOP`), NOT inside `clearBuffer()`. When `DuplexMixerOutput.immediateYieldFlush()`
 * or `ResumeBufferOutput.clearBuffer()` ran on a confirmed barge-in without a prior `pauseNow()`,
 * ~1,000 ms of PCM already queued in Rust `rtc.AudioSource` kept playing out to the caller.
 *
 * With `DUPLEX_FAST_YIELD=on`:
 * 1. Confirmed barge-in flushes force `ResumeBufferOutput.pauseNow()` (triggering `__ferniClearOnPause`
 *    -> `audioSource.clearQueue()` + truthful `sourceDiscardedDuration`/`reportRun` captions) or
 *    directly drain `audioSource.clearQueue()` before `clearBuffer()`.
 * 2. Explicit floor-taking cue words ("wait", "sorry", "hold", "stop", "actually", ...) confirm an
 *    interruption immediately at 1 non-echo word (2 for other substantive words), while pure
 *    backchannels ("mm-hmm", "yeah", "uh-huh", "right", "okay") still never cut Ferni off.
 *
 * @module agents/multi-agent/duplex-fast-yield
 */

import type { voice } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import type { DeliveredBoundaryLedger } from '../../speech/turn-taking/index.js';
import {
  commitHardFlushBoundary,
  directRustWebRtcOutputOn,
  flushDirectWebRtcSource,
  flushDirectWebRtcSourceWithReceipt,
  type DirectWebRtcFlushReceipt,
  type HardFlushBoundaryCommitParams,
  type HardFlushBoundaryCommitResult,
} from './direct-rust-webrtc-output.js';

/** Whether sub-second full-duplex hardware queue drain + cue fast-path is active (off by default). */
export function duplexFastYieldOn(env: Env = process.env): boolean {
  return flagOn('DUPLEX_FAST_YIELD', env);
}

/** Floor-taking starter cues that unambiguously signal an interruption (never pure backchannels). */
const EXPLICIT_INTERRUPT_CUES = new Set([
  'wait',
  'sorry',
  'hold',
  'hang',
  'stop',
  'actually',
  'pause',
  'cancel',
  'skip',
  'nevermind',
]);

interface ClearableAudioSource {
  readonly queuedDuration?: number;
  clearQueue?: () => void;
}

interface ChainNode {
  readonly nextInChain?: unknown;
  readonly audioSource?: ClearableAudioSource;
  pauseNow?: () => void;
  dropCutReply?: () => void;
  pause?: () => void;
  readonly canPause?: boolean;
}

function asChainNode(value: unknown): ChainNode | null {
  return value !== null && value !== undefined && typeof value === 'object'
    ? (value as ChainNode)
    : null;
}

function pauseResumeBufferNode(node: ChainNode, dropCut: boolean): boolean {
  if (typeof node.pauseNow !== 'function') return false;
  node.pauseNow();
  if (dropCut && typeof node.dropCutReply === 'function') node.dropCutReply();
  return true;
}

function findChainAudioSource(start: ChainNode | null): ClearableAudioSource | undefined {
  let node = start;
  while (node) {
    if (typeof node.audioSource?.clearQueue === 'function') return node.audioSource;
    node = asChainNode(node.nextInChain);
  }
  return undefined;
}

export interface HardFlushBoundaryContext {
  readonly ledger?: DeliveredBoundaryLedger;
  readonly replyId?: string;
  readonly emittedPlaybackMs?: number;
  readonly sessionId?: string;
  readonly onBoundaryCommitted?: (result: HardFlushBoundaryCommitResult) => void;
}

function readPrePauseQueuedMs(audioSource: ClearableAudioSource | undefined): number {
  const q = audioSource?.queuedDuration;
  return typeof q === 'number' && Number.isFinite(q) && q > 0 ? q : 0;
}

function buildCommitParams(
  audioSource: ClearableAudioSource | undefined,
  boundary: HardFlushBoundaryContext,
  env: Env,
  preFlushQueuedMs?: number
): HardFlushBoundaryCommitParams {
  return {
    audioSource,
    ledger: boundary.ledger,
    replyId: boundary.replyId,
    emittedPlaybackMs: boundary.emittedPlaybackMs,
    preFlushQueuedMs,
    sessionId: boundary.sessionId,
    env,
  };
}

function clearAudioSourceFallback(
  audioSource: ClearableAudioSource | undefined,
  env: Env,
  boundary?: HardFlushBoundaryContext
): 'source_clear_queue' | 'none' {
  if (boundary) {
    const result = commitHardFlushBoundary(buildCommitParams(audioSource, boundary, env));
    if (result.flushed) {
      boundary.onBoundaryCommitted?.(result);
      return 'source_clear_queue';
    }
  } else {
    const receipt: DirectWebRtcFlushReceipt = flushDirectWebRtcSourceWithReceipt(audioSource, env);
    if (receipt.flushed) return 'source_clear_queue';
  }
  if (audioSource?.clearQueue && (audioSource.queuedDuration ?? 1) > 0) {
    audioSource.clearQueue();
    return 'source_clear_queue';
  }
  return 'none';
}

function flushDownstreamOnDropCut(
  downstreamSource: ClearableAudioSource | undefined,
  preFlushQueuedMs: number,
  env: Env,
  boundary?: HardFlushBoundaryContext
): void {
  if (!boundary) {
    flushDirectWebRtcSource(downstreamSource, env);
    return;
  }
  const result = commitHardFlushBoundary(
    buildCommitParams(downstreamSource, boundary, env, preFlushQueuedMs)
  );
  if (result.flushed) boundary.onBoundaryCommitted?.(result);
}

function pauseAndFlushResumeNode(params: {
  readonly node: ChainNode;
  readonly audioSource: ClearableAudioSource | undefined;
  readonly dropCut: boolean;
  readonly directOn: boolean;
  readonly env: Env;
  readonly boundary?: HardFlushBoundaryContext;
}): void {
  const { node, audioSource, dropCut, directOn, env, boundary } = params;
  const downstreamSource = dropCut
    ? (audioSource ?? findChainAudioSource(asChainNode(node.nextInChain)))
    : undefined;
  const preFlushQueuedMs = readPrePauseQueuedMs(downstreamSource);
  pauseResumeBufferNode(node, dropCut);
  if (dropCut && directOn) {
    flushDownstreamOnDropCut(downstreamSource, preFlushQueuedMs, env, boundary);
  } else if (
    dropCut &&
    downstreamSource?.clearQueue &&
    (downstreamSource.queuedDuration ?? 0) > 0
  ) {
    downstreamSource.clearQueue();
  }
}

/**
 * Drain any hardware `rtc.AudioSource` queue in `output` before `clearBuffer()` or `session.interrupt()`.
 * Prefers `ResumeBufferOutput.pauseNow()` so `BARGE_IN_FAST_STOP` (`__ferniClearOnPause`) runs
 * with exact `sourceDiscardedDuration` and `reportRun` caption alignment; when `dropCut` is true,
 * also calls `dropCutReply()` so the forwarder stops immediately without waiting on LiveKit's gate.
 */
export function drainOutputQueueBeforeClear(
  output: voice.AudioOutput | null | undefined,
  env: Env = process.env,
  dropCut = false,
  boundary?: HardFlushBoundaryContext
): 'resume_buffer_pause' | 'source_clear_queue' | 'none' {
  const directOn = directRustWebRtcOutputOn(env);
  if (!output || (!duplexFastYieldOn(env) && !directOn)) return 'none';

  let audioSource: ClearableAudioSource | undefined;
  let node = asChainNode(output);
  while (node) {
    if (typeof node.pauseNow === 'function') {
      pauseAndFlushResumeNode({ node, audioSource, dropCut, directOn, env, boundary });
      return 'resume_buffer_pause';
    }
    if (!audioSource && typeof node.audioSource?.clearQueue === 'function') {
      ({ audioSource } = node);
    }
    node = asChainNode(node.nextInChain);
  }

  return clearAudioSourceFallback(audioSource, env, boundary);
}

/**
 * Determine minimum non-backchannel, non-echo word count required to interrupt under
 * `DUPLEX_FAST_YIELD=on`. Explicit cues ("wait", "sorry", "hold on", "stop", "actually")
 * yield at 1 word; other substantive caller speech yields at 2 words (down from 3).
 */
export function fastYieldMinWords(
  transcriptWords: readonly string[],
  defaultMinWords: number,
  env: Env = process.env
): number {
  if (!duplexFastYieldOn(env) || transcriptWords.length === 0) return defaultMinWords;
  const first = transcriptWords[0] ?? '';
  if (EXPLICIT_INTERRUPT_CUES.has(first)) return 1;
  return Math.min(defaultMinWords, 2);
}

/**
 * Two-rule acoustic barge-in physics for `DUPLEX_FAST_YIELD=on`:
 * - Single-burst backchannels ("Mm-hmm" 460 ms, "Yeah" 420 ms, "Uh-huh" 552 ms) stay below
 *   `SINGLE_BURST_CONFIRM_MS` (620 ms) and survive 100%.
 * - Multi-burst floor takes ("Wait, [100 ms] sorry...", "No, [100 ms] hold on...") bridge
 *   inter-word pauses up to `MULTI_BURST_MAX_GAP_MS` (440 ms) and yield as soon as Burst 2
 *   reaches `SECOND_BURST_MIN_MS` (40 ms) with cumulative voiced >= `MULTI_BURST_VOICED_MS` (280 ms).
 */
const SINGLE_BURST_CONFIRM_MS = 720;
const ASSERTIVE_CONFIRM_MS = 220;
const ASSERTIVE_MIN_VOICED_MS = 220;
const ASSERTIVE_RMS_DB = -18;
const ASSERTIVE_MIN_ZCR = 0.1;
// v37/v51 true 16 kHz ZCR consonant/fricative floor-take discrimination:
// live backchannels (Mm-hmm/Yeah/Uh-huh, <=600 Hz) stay < 0.09 ZCR, while real interrupts
// ("Wait, sorry...") deliver >= 60 ms of 0.18-0.29 ZCR right in the onset.
const CONSONANT_RMS_DB = -30;
const CONSONANT_MIN_ZCR = 0.14;
const CONSONANT_CONFIRM_MS = 60;
const CONSONANT_MIN_VOICED_MS = 220;
const FIRST_BURST_MIN_MS = 180;
const MULTI_BURST_MIN_GAP_MS = 120;
const MULTI_BURST_MAX_GAP_MS = 440;
const SECOND_BURST_MIN_MS = 20;
const MULTI_BURST_VOICED_MS = 300;

export interface FastYieldAcousticFeatures {
  readonly rmsDb?: number;
  readonly zcr?: number;
}

interface FastYieldAcousticVerdict {
  readonly shouldYield: boolean;
  readonly reason: 'assertive_floor_take' | 'multi_burst' | 'sustained' | 'none';
  readonly burstCount: number;
  readonly totalVoicedMs: number;
  readonly confirmMs: number;
}

interface FastYieldAcousticTracker {
  readonly reset: () => void;
  readonly observeQuiet: (frameDurationMs: number) => boolean;
  readonly observeSpeech: (
    frameDurationMs: number,
    tuning: { readonly bargeInMinSpeechMs: number; readonly route?: string },
    features?: FastYieldAcousticFeatures
  ) => FastYieldAcousticVerdict;
}

function isAssertiveFloorTakeFrame(
  route: string | undefined,
  features?: FastYieldAcousticFeatures
): boolean {
  if (route === 'speakerphone' || !features) return false;
  const { rmsDb, zcr } = features;
  return (
    typeof rmsDb === 'number' &&
    Number.isFinite(rmsDb) &&
    rmsDb >= ASSERTIVE_RMS_DB &&
    typeof zcr === 'number' &&
    Number.isFinite(zcr) &&
    zcr >= ASSERTIVE_MIN_ZCR
  );
}

function isCrispConsonantFrame(
  route: string | undefined,
  features?: FastYieldAcousticFeatures
): boolean {
  if (route === 'speakerphone' || !features) return false;
  const { rmsDb, zcr } = features;
  return (
    typeof rmsDb === 'number' &&
    Number.isFinite(rmsDb) &&
    rmsDb >= CONSONANT_RMS_DB &&
    typeof zcr === 'number' &&
    Number.isFinite(zcr) &&
    zcr >= CONSONANT_MIN_ZCR
  );
}

function buildSpeechVerdict(params: {
  readonly burstCount: number;
  readonly currentBurstMs: number;
  readonly totalVoicedMs: number;
  readonly assertiveVoicedMs: number;
  readonly consonantVoicedMs: number;
  readonly confirmMs: number;
}): FastYieldAcousticVerdict {
  const {
    burstCount,
    currentBurstMs,
    totalVoicedMs,
    assertiveVoicedMs,
    consonantVoicedMs,
    confirmMs,
  } = params;
  const consonantFloorTake =
    consonantVoicedMs >= CONSONANT_CONFIRM_MS && totalVoicedMs >= CONSONANT_MIN_VOICED_MS;
  const assertiveFloorTake =
    assertiveVoicedMs >= ASSERTIVE_CONFIRM_MS && totalVoicedMs >= ASSERTIVE_MIN_VOICED_MS;
  if (assertiveFloorTake || consonantFloorTake) {
    return {
      shouldYield: true,
      reason: 'assertive_floor_take',
      burstCount: Math.max(1, burstCount + 1),
      totalVoicedMs,
      confirmMs: consonantFloorTake ? CONSONANT_MIN_VOICED_MS : ASSERTIVE_MIN_VOICED_MS,
    };
  }
  if (
    burstCount >= 1 &&
    currentBurstMs >= SECOND_BURST_MIN_MS &&
    totalVoicedMs >= MULTI_BURST_VOICED_MS
  ) {
    return {
      shouldYield: true,
      reason: 'multi_burst',
      burstCount: burstCount + 1,
      totalVoicedMs,
      confirmMs,
    };
  }
  if (totalVoicedMs >= confirmMs) {
    return {
      shouldYield: true,
      reason: 'sustained',
      burstCount: Math.max(1, burstCount + 1),
      totalVoicedMs,
      confirmMs,
    };
  }
  return {
    shouldYield: false,
    reason: 'none',
    burstCount: burstCount + 1,
    totalVoicedMs,
    confirmMs,
  };
}

/** Stateful multi-burst + assertive high-ZCR + sustained acoustic barge-in tracker. */
export function createFastYieldAcousticTracker(): FastYieldAcousticTracker {
  let burstCount = 0;
  let currentBurstMs = 0;
  let totalVoicedMs = 0;
  let assertiveVoicedMs = 0;
  let consonantVoicedMs = 0;
  let quietGapMs = 0;
  let inBurst = false;

  const reset = (): void => {
    [burstCount, currentBurstMs, totalVoicedMs, assertiveVoicedMs, consonantVoicedMs, quietGapMs] =
      [0, 0, 0, 0, 0, 0];
    inBurst = false;
  };

  return {
    reset,
    observeQuiet(frameDurationMs: number): boolean {
      quietGapMs += frameDurationMs;
      if (inBurst && quietGapMs >= MULTI_BURST_MIN_GAP_MS) {
        if (currentBurstMs >= FIRST_BURST_MIN_MS) burstCount += 1;
        currentBurstMs = 0;
        inBurst = false;
      }
      if (quietGapMs >= MULTI_BURST_MAX_GAP_MS) {
        reset();
        return true;
      }
      return false;
    },
    observeSpeech(frameDurationMs, tuning, features): FastYieldAcousticVerdict {
      quietGapMs = 0;
      inBurst = true;
      currentBurstMs += frameDurationMs;
      totalVoicedMs += frameDurationMs;
      if (isAssertiveFloorTakeFrame(tuning.route, features)) {
        assertiveVoicedMs += frameDurationMs;
      }
      if (isCrispConsonantFrame(tuning.route, features)) {
        consonantVoicedMs += frameDurationMs;
      }
      const confirmMs =
        tuning.route === 'speakerphone'
          ? Math.max(SINGLE_BURST_CONFIRM_MS, tuning.bargeInMinSpeechMs)
          : SINGLE_BURST_CONFIRM_MS;
      return buildSpeechVerdict({
        burstCount,
        currentBurstMs,
        totalVoicedMs,
        assertiveVoicedMs,
        consonantVoicedMs,
        confirmMs,
      });
    },
  };
}

/** Resolve acoustic yield confirmation for `createMicBargeInActuator` under `DUPLEX_FAST_YIELD`. */
export function evaluateAcousticYieldConfirm(params: {
  readonly tracker: FastYieldAcousticTracker;
  readonly frameDurationMs: number;
  readonly speechAccumMs: number;
  readonly fallbackConfirmMs: number;
  readonly tuning: { readonly bargeInMinSpeechMs: number; readonly route?: string };
  readonly features?: FastYieldAcousticFeatures;
  readonly env?: Env;
}): FastYieldAcousticVerdict {
  if (duplexFastYieldOn(params.env)) {
    return params.tracker.observeSpeech(params.frameDurationMs, params.tuning, params.features);
  }
  return {
    shouldYield: params.speechAccumMs >= params.fallbackConfirmMs,
    reason: 'sustained',
    burstCount: 1,
    totalVoicedMs: params.speechAccumMs,
    confirmMs: params.fallbackConfirmMs,
  };
}
