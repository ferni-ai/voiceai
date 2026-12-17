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
  pause?: () => void;
  readonly canPause?: boolean;
}

/**
 * Drain any hardware `rtc.AudioSource` queue in `output` before `clearBuffer()` runs.
 * Prefers `ResumeBufferOutput.pauseNow()` so `BARGE_IN_FAST_STOP` (`__ferniClearOnPause`) runs
 * with exact `sourceDiscardedDuration` and `reportRun` caption alignment; falls back to direct
 * `audioSource.clearQueue()` when no `ResumeBufferOutput` sits in the chain.
 */
export function drainOutputQueueBeforeClear(
  output: voice.AudioOutput | null | undefined,
  env: Env = process.env
): 'resume_buffer_pause' | 'source_clear_queue' | 'none' {
  if (!output || !duplexFastYieldOn(env)) return 'none';

  let audioSource: ClearableAudioSource | undefined;
  let cursor: unknown = output;
  while (cursor !== null && cursor !== undefined && typeof cursor === 'object') {
    const { pauseNow, audioSource: src, nextInChain } = cursor as ChainNode;
    if (typeof pauseNow === 'function') {
      (cursor as { pauseNow: () => void }).pauseNow();
      return 'resume_buffer_pause';
    }
    if (!audioSource && src && typeof src.clearQueue === 'function') {
      audioSource = src;
    }
    cursor = nextInChain;
  }

  if (audioSource && typeof audioSource.clearQueue === 'function') {
    const queued = audioSource.queuedDuration;
    if (queued === undefined || queued > 0) {
      audioSource.clearQueue();
      return 'source_clear_queue';
    }
  }
  return 'none';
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
