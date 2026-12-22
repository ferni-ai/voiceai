/**
 * Internal helpers for `continuation-tts.ts`:
 * - sentence boundary watchers and bounded first-chunk read timeout
 * - mid-thought self-interrupt pivot state tracking (`MID_THOUGHT_PIVOTS`)
 * - Taste-2 session boundary ledger hook
 *
 * @module speech/tts-gateway/continuation-helpers
 */

import type { ReplyStream } from './providers/cartesia-reply-stream.js';
import type { WordTimingObserver } from './word-timings.js';
import { getSessionBoundaryLedger, taste2BoundaryTruncationOn } from '../turn-taking/index.js';
import {
  createMidThoughtPivotTracker,
  evaluateMidThoughtPivot,
  isMidThoughtGateOpen,
  midThoughtPivotsEnabled,
  type AhaMicroLiftCue,
  type MidThoughtInsight,
  type MidThoughtPivotOptions,
  type MidThoughtPivotTracker,
} from './mid-thought-pivot.js';

/** The voice settings in force on the Cartesia context. */
export interface VoiceState {
  speed: number;
  volume: number;
  emotion?: string;
}

// A full stop, ! or ?; not an ellipsis ("my window... reminds me" runs on).
export const ENDS_SENTENCE = /(?:[!?]|(?<!\.)\.)["'”’)\]]*$/;
// The same end with a space after it: the sentence is over ("3.5" and "..." are not).
const SENTENCE_THEN_SPACE = /(?:[!?]|(?<!\.)\.(?!\.))["'”’)\]]*\s/;

export const WAIT_EXPIRED = Symbol('wait-expired');

/**
 * The reply's first full sentence (the 'sentence' stage): `onSentence` runs once, when the text
 * added so far first holds an end with a space after it, or at end() of a reply that ran out
 * without one. A reply cut before either never calls it.
 */
export function firstSentenceWatch(onSentence: () => void): {
  add: (value: string) => void;
  end: () => void;
} {
  let text: string | null = '';
  const mark = (): void => {
    text = null;
    onSentence();
  };
  return {
    add: (value) => {
      if (text === null) return;
      text += value;
      if (SENTENCE_THEN_SPACE.test(text)) mark();
    },
    end: () => {
      if (text !== null) mark();
    },
  };
}

export interface ReplyPivotState {
  readonly opts: MidThoughtPivotOptions;
  readonly tracker: MidThoughtPivotTracker;
  readonly clock: () => number;
  push1StartedAt: number | null;
  push2Flushed: boolean;
  push2FlushedAt: number | null;
  evaluated: boolean;
}

export function createReplyPivotState(
  opts: MidThoughtPivotOptions | undefined
): ReplyPivotState | null {
  if (!opts || !midThoughtPivotsEnabled(opts.env)) return null;
  const initialGate = typeof opts.gate === 'function' ? opts.gate() : opts.gate;
  if (typeof opts.gate !== 'function' && !isMidThoughtGateOpen(initialGate)) return null;
  return {
    opts,
    tracker: opts.tracker ?? createMidThoughtPivotTracker(),
    clock: opts.now ?? Date.now,
    push1StartedAt: null,
    push2Flushed: false,
    push2FlushedAt: null,
    evaluated: false,
  };
}

export function applyMidThoughtPivot(
  pivot: ReplyPivotState,
  current: ReplyStream,
  state: VoiceState
): { state: VoiceState; afterSentence: boolean } | null {
  if (pivot.evaluated || pivot.push1StartedAt === null) return null;
  pivot.evaluated = true;
  const gate = typeof pivot.opts.gate === 'function' ? pivot.opts.gate() : pivot.opts.gate;
  const insight: MidThoughtInsight | null | undefined = pivot.opts.getInsight();
  const decision = evaluateMidThoughtPivot({
    insight,
    gate,
    push1StartedAt: pivot.push1StartedAt,
    push2Flushed: pivot.push2Flushed,
    push2FlushedAt: pivot.push2FlushedAt,
    turnIndex: pivot.opts.turnIndex,
    tracker: pivot.tracker,
    budgetCheck: pivot.opts.budgetCheck,
    isProVoiceClone: pivot.opts.isProVoiceClone,
    voiceId: pivot.opts.voiceId,
    personaId: pivot.opts.personaId,
    sessionKey: pivot.opts.sessionKey,
    resolvePivotPrefix: pivot.opts.resolvePivotPrefix,
    env: pivot.opts.env,
  });
  if (!decision.approved) return null;
  const cue: AhaMicroLiftCue = decision.visualCue;
  pivot.opts.onVisualCue?.(cue);
  current.push(`${decision.ttsText} `);
  return {
    state: decision.speedRatio !== null ? { ...state, speed: decision.speedRatio } : state,
    afterSentence: ENDS_SENTENCE.test(decision.plainText),
  };
}

export function markPivotPush(pivot: ReplyPivotState, isFirstPush: boolean): void {
  if (isFirstPush) {
    if (pivot.push1StartedAt === null) pivot.push1StartedAt = pivot.clock();
  } else if (!pivot.push2Flushed) {
    pivot.push2Flushed = true;
    pivot.push2FlushedAt = pivot.clock();
  }
}

export function taste2SessionHook(sessionId: string | undefined):
  | {
      append: (text: string) => void;
      observer: WordTimingObserver;
    }
  | undefined {
  if (!taste2BoundaryTruncationOn()) return undefined;
  const ledger = getSessionBoundaryLedger(sessionId);
  if (!ledger) return undefined;
  const replyId = `reply-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    append: (text) => ledger.appendText(replyId, text, sessionId),
    observer: {
      onWordTimings: (entries) => ledger.recordWordTimings(replyId, entries),
      onPlaybackMs: (emittedMs) => ledger.advancePlayback(replyId, emittedMs),
    },
  };
}

export async function readWithTimeout(
  pending: Promise<{ done: boolean; value?: string }>,
  remainingMs: number
): Promise<{ done: boolean; value?: string } | typeof WAIT_EXPIRED> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<typeof WAIT_EXPIRED>((resolve) => {
        timer = setTimeout(() => resolve(WAIT_EXPIRED), Math.max(0, remainingMs));
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
