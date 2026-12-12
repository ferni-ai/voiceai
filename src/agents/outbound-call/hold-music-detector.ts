/**
 * Telephony v2 hold-music & hold-loop detector.
 *
 * Detects automated hold announcements, repeating prompts, and sustained
 * music-to-speech acoustic signatures so outbound call sessions pause LLM
 * token burn during hold and immediately wake when a live human representative
 * speaks.
 *
 * Strictly gated behind `TELEPHONY_V2_IVR_HOLD` (off by default).
 *
 * @module agents/outbound-call/hold-music-detector
 */

import { createHash } from 'node:crypto';
import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTelephonyV2IvrHoldEnabled } from './dtmf-ivr-navigator.js';

const log = createLogger({ module: 'telephony-hold-music' });

const HOLD_PHRASE_PATTERNS: readonly RegExp[] = [
  /\byour call is (?:very )?important to us\b/i,
  /\bplease (?:continue to )?(?:hold|stay on the line|wait)\b/i,
  /\ball (?:of our )?(?:representatives|agents|associates|operators) are (?:currently )?(?:busy|assisting|helping)\b/i,
  /\b(?:next|first) available (?:representative|agent|associate|operator)\b/i,
  /\bestimated wait time\b/i,
  /\bthank you for (?:your )?(?:patience|holding|waiting)\b/i,
  /\byou are (?:currently )?(?:caller )?number \d+ in (?:the )?queue\b/i,
];

const LIVE_HUMAN_WAKE_PATTERNS: readonly RegExp[] = [
  /\bhow (?:can|may) i help you\b/i,
  /\bthanks? for holding\b.*\b(?:this is|my name is|how (?:can|may) i)\b/i,
  /\bwho am i speaking with\b/i,
  /\b(?:hello|hi)[,!]?\s+(?:this is|my name is|speaking)\b/i,
  /\bwhat can i do for you today\b/i,
];

export type HoldDetectorState = 'active_conversation' | 'on_hold' | 'resumed_human';

export interface HoldSignalSample {
  readonly timestampMs: number;
  readonly transcript?: string;
  readonly musicConfidence?: number;
  readonly speechConfidence?: number;
  readonly rmsDb?: number;
}

export interface HoldObservationResult {
  readonly state: HoldDetectorState;
  readonly llmPaused: boolean;
  readonly shouldWakeForHuman: boolean;
  readonly timedOut: boolean;
  readonly holdDurationMs: number;
  readonly suppressedLlmTurns: number;
  readonly reason: string;
}

interface HoldDetectorOptions {
  readonly callId: string;
  readonly minMusicHoldMs?: number;
  readonly maxHoldMs?: number;
  readonly musicThreshold?: number;
  readonly humanSpeechThreshold?: number;
  readonly env?: Env;
}

function transcriptHash(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12);
}

function matchesHoldAnnouncement(text: string): boolean {
  return HOLD_PHRASE_PATTERNS.some((pattern) => pattern.test(text));
}

function matchesLiveHumanGreeting(text: string): boolean {
  return LIVE_HUMAN_WAKE_PATTERNS.some((pattern) => pattern.test(text));
}

export class HoldMusicDetector {
  private readonly callId: string;
  private readonly minMusicHoldMs: number;
  private readonly maxHoldMs: number;
  private readonly musicThreshold: number;
  private readonly humanSpeechThreshold: number;
  private readonly env?: Env;

  private state: HoldDetectorState = 'active_conversation';
  private musicStreakStartMs: number | null = null;
  private holdStartedAtMs: number | null = null;
  private suppressedLlmTurns = 0;
  private readonly seenTranscriptHashes = new Map<string, number>();

  constructor(options: HoldDetectorOptions) {
    this.callId = options.callId;
    this.minMusicHoldMs = options.minMusicHoldMs ?? 3_000;
    this.maxHoldMs = options.maxHoldMs ?? 25 * 60_000;
    this.musicThreshold = options.musicThreshold ?? 0.72;
    this.humanSpeechThreshold = options.humanSpeechThreshold ?? 0.65;
    this.env = options.env;
  }

  getState(): HoldDetectorState {
    return this.state;
  }

  isLlmPaused(): boolean {
    return this.state === 'on_hold';
  }

  private enterHold(nowMs: number, reason: string): HoldObservationResult {
    const alreadyOnHold = this.state === 'on_hold';
    this.state = 'on_hold';
    if (this.holdStartedAtMs === null) this.holdStartedAtMs = nowMs;
    this.suppressedLlmTurns += 1;
    const holdDurationMs = Math.max(0, nowMs - this.holdStartedAtMs);
    const timedOut = holdDurationMs >= this.maxHoldMs;
    if (!alreadyOnHold || timedOut) {
      log.info(
        {
          callId: this.callId,
          state: this.state,
          llmPaused: true,
          holdDurationMs,
          suppressedLlmTurns: this.suppressedLlmTurns,
          timedOut,
          reason,
        },
        timedOut ? 'Hold max duration exceeded' : 'Entered hold mode; pausing LLM token burn'
      );
    }
    return {
      state: this.state,
      llmPaused: true,
      shouldWakeForHuman: false,
      timedOut,
      holdDurationMs,
      suppressedLlmTurns: this.suppressedLlmTurns,
      reason,
    };
  }

  private wakeForHuman(nowMs: number, reason: string): HoldObservationResult {
    const holdDurationMs =
      this.holdStartedAtMs !== null ? Math.max(0, nowMs - this.holdStartedAtMs) : 0;
    this.state = 'resumed_human';
    this.holdStartedAtMs = null;
    this.musicStreakStartMs = null;
    log.info(
      {
        callId: this.callId,
        state: this.state,
        llmPaused: false,
        holdDurationMs,
        suppressedLlmTurns: this.suppressedLlmTurns,
        reason,
      },
      'Live human rep detected; resuming LLM and signaling patch-in readiness'
    );
    return {
      state: this.state,
      llmPaused: false,
      shouldWakeForHuman: true,
      timedOut: false,
      holdDurationMs,
      suppressedLlmTurns: this.suppressedLlmTurns,
      reason,
    };
  }

  observe(sample: HoldSignalSample): HoldObservationResult {
    if (!isTelephonyV2IvrHoldEnabled(this.env)) {
      return {
        state: 'active_conversation',
        llmPaused: false,
        shouldWakeForHuman: false,
        timedOut: false,
        holdDurationMs: 0,
        suppressedLlmTurns: 0,
        reason: 'flag_off',
      };
    }

    const text = sample.transcript?.trim() ?? '';
    const musicConf = sample.musicConfidence ?? 0;
    const speechConf = sample.speechConfidence ?? (text.length > 0 ? 0.8 : 0);

    if (text.length > 0) {
      if (matchesHoldAnnouncement(text)) {
        this.musicStreakStartMs = null;
        return this.enterHold(sample.timestampMs, 'hold_announcement_matched');
      }

      const hash = transcriptHash(text);
      const count = (this.seenTranscriptHashes.get(hash) ?? 0) + 1;
      this.seenTranscriptHashes.set(hash, count);
      if (count >= 2 && text.length >= 20) {
        return this.enterHold(sample.timestampMs, 'hold_loop_repeated_prompt');
      }

      if (
        this.state === 'on_hold' &&
        (matchesLiveHumanGreeting(text) ||
          (speechConf >= this.humanSpeechThreshold && musicConf < 0.45))
      ) {
        return this.wakeForHuman(sample.timestampMs, 'live_human_rep_speech');
      }
    }

    const isAcousticHold = musicConf >= this.musicThreshold && speechConf <= 0.35;
    if (isAcousticHold) {
      if (this.musicStreakStartMs === null) this.musicStreakStartMs = sample.timestampMs;
      if (sample.timestampMs - this.musicStreakStartMs >= this.minMusicHoldMs) {
        return this.enterHold(sample.timestampMs, 'acoustic_hold_music');
      }
    } else {
      this.musicStreakStartMs = null;
    }

    if (this.state === 'on_hold') {
      return this.enterHold(sample.timestampMs, 'still_on_hold');
    }

    return {
      state: this.state,
      llmPaused: false,
      shouldWakeForHuman: false,
      timedOut: false,
      holdDurationMs: 0,
      suppressedLlmTurns: this.suppressedLlmTurns,
      reason: 'active_line',
    };
  }
}
