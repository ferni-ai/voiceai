/**
 * Voice a streamed LLM reply as one continuous TTS generation.
 *
 * The LLM's text is cut at sentence boundaries (never inside markup), cleaned,
 * and pushed into a single provider reply stream as it arrives, so synthesis
 * starts on the first sentence while the model is still writing the rest, and
 * the provider keeps one tone and rhythm across the whole reply. Emotion,
 * speed and volume tags travel inline with the sentence they belong to and
 * hold until changed, so the reply keeps its pacing and emotional colour
 * without splitting the generation.
 *
 * @module speech/tts-gateway/continuation-tts
 */

import type { AudioFrame } from '@livekit/rtc-node';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { ReadableStream } from 'node:stream/web';

import {
  findChunkEnd,
  findFirstChunkEnd,
  findFirstWordEnd,
  isShortVocativeOpening,
} from './chunk-boundary.js';
import { leadSilenceTrimEnabled, trimLeadingSilence } from './lead-silence.js';
import { decideEmotion, STABLE_EMOTIONS } from './director/emotion.js';
import { withFallingVocative } from './name-intonation.js';
import { sendReplyTone } from './reply-tone-signal.js';
import type { ReplyStream } from './providers/cartesia-reply-stream.js';
import type { SSMLProsodyConfig } from './types.js';
import { ReplyWordTimings, type WordTimingObserver } from './word-timings.js';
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
import { flagOn } from '../../config/env-flag.js';

// Big emotions widened the voice's pitch range (8.7 to 10.9 st) and swung it
// between turns; only the measured-stable set reaches Cartesia (#180).
const STABLE = new Set<string>(STABLE_EMOTIONS);
const stable = (e?: string): string | undefined => (e && STABLE.has(e) ? e : undefined);

/** The first piece may be a clause (see findFirstChunkEnd): start talking sooner. */
const MIN_FIRST_CHUNK = 12;
/**
 * Once the first-chunk wait has run out, a shorter opening ("Yeah, ") goes
 * rather than waiting for the next token (it held first audio up to ~640 ms
 * on dev, 2026-10-04); the continuation carries the intonation on.
 */
const MIN_EXPIRED_FIRST_CHUNK = 4;
/**
 * How long the first piece may wait for a clause break once the model's text
 * starts arriving, before it goes out cut at a word boundary instead.
 */
export const FIRST_CHUNK_WAIT_MS = 150;
const WAIT_EXPIRED = Symbol('wait-expired');

/** The voice settings in force on the Cartesia context. */
interface VoiceState {
  speed: number;
  volume: number;
  emotion?: string;
}

/**
 * Tags that move the context from `from` to `to`. Inline tags persist on a
 * Cartesia context until changed, so a tag is written only when a setting
 * changes, including an explicit return to 1 (which prosodyTags would skip).
 */
/** A reply's relative speed on the session base, within Cartesia's 0.6-1.5. */
export function scaleSpeed(base: number, relative: number): number {
  return Math.round(Math.min(1.5, Math.max(0.6, base * relative)) * 100) / 100;
}

export function voiceStateTags(from: VoiceState, to: VoiceState): string {
  let tags = '';
  if (to.speed !== from.speed) tags += `<speed ratio="${to.speed}"/>`;
  if (to.volume !== from.volume) tags += `<volume ratio="${to.volume}"/>`;
  if (to.emotion && to.emotion !== from.emotion) tags += `<emotion value="${to.emotion}"/>`;
  return tags;
}

const MIN_CHUNK = 15;

/**
 * The reply's first full sentence (the 'sentence' stage): `onSentence` runs once, when the text
 * added so far first holds an end with a space after it, or at end() of a reply that ran out
 * without one. A reply cut before either never calls it.
 */
function firstSentenceWatch(onSentence: () => void): { add(value: string): void; end(): void } {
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
/**
 * A beat of silence between sentences, written by code between pieces that end
 * a sentence. Off by default: Cartesia splits the generation at every <break>
 * (sonic-3 SSML docs), and with one after each sentence a dev call heard the
 * reply break up between sentences (2026-10-04). Sonic already pauses at a
 * full stop. CASCADE_SENTENCE_BREAK_MS turns it on for listening tests.
 */
export const DEFAULT_SENTENCE_BREAK_MS = 0;
export function sentenceBreakMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.CASCADE_SENTENCE_BREAK_MS;
  const ms = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0
    ? Math.min(Math.round(ms), 2000)
    : DEFAULT_SENTENCE_BREAK_MS;
}
// A full stop, ! or ?; not an ellipsis ("my window... reminds me" runs on).
const ENDS_SENTENCE = /(?:[!?]|(?<!\.)\.)["'”’)\]]*$/;
// The same end with a space after it: the sentence is over ("3.5" and "..." are not).
const SENTENCE_THEN_SPACE = /(?:[!?]|(?<!\.)\.(?!\.))["'”’)\]]*\s/;

export interface ContinuationOptions {
  textStream: NodeReadableStream<string>;
  reply: ReplyStream;
  /**
   * Opens another reply stream on the same voice. When given, a change of
   * emotion mid-reply continues on a fresh generation: Cartesia calls emotion
   * shifts inside one generation highly experimental and recommends a separate
   * context per emotion. Audio still plays in order, with the next context
   * generating while the previous one plays.
   */
  openReply?: () => ReplyStream;
  /** Strip markup and instruction blocks; returns speakable text and its prosody. */
  sanitize(chunk: string): { text: string; prosody: SSMLProsodyConfig };
  /** Render the opening prosody as inline tags for the first push. */
  openingTags(prosody: SSMLProsodyConfig): string;
  /** The caller's name as the session has it (NAME_FALLING_SPLIT, name-intonation.ts). */
  callerName?: string;
  /** The caller's detected mood; the first sentence answers it when the reply names no emotion. */
  emotion?: string;
  /**
   * Session base speed (pace matching). Speed tags in the reply are relative
   * to it: "0.9" on a 1.05 base plays at 0.95.
   */
  baseSpeed?: number;
  /** The call's session: the reply's tone goes to its client (reply-tone-signal.ts). */
  sessionId?: string;
  toFrames(pcm: ArrayBuffer): Iterable<AudioFrame>;
  /**
   * Called at the reply's first audio. Its `hold`, when present, is awaited
   * first: an opening sound still playing keeps the reply from starting on
   * top of it (reply-activity.ts). `trimmed` gets the leading silence dropped
   * (lead-silence.ts).
   */
  onFirstAudio: (() => void) & { hold?: () => Promise<void>; trimmed?: (ms: number) => void };
  /** Drop Sonic's leading silence (default: CASCADE_TRIM_LEAD_SILENCE). */
  trimLeadSilence?: boolean;
  /** Pause between sentences in ms; defaults to sentenceBreakMs() (env). */
  sentenceBreakMs?: number;
  /** Override FIRST_CHUNK_WAIT_MS (tests). */
  firstChunkWaitMs?: number;
  /** Timing marks for the first-audio log: first LLM text in, first text sent, first full sentence in. */
  onStage?(stage: 'text' | 'push' | 'sentence'): void;
  onError(error: unknown, phase: 'text' | 'audio'): void;
  /** Put the reply stream's word timings on the frames (default: TTS_ALIGNED_TRANSCRIPT). */
  wordTimings?: boolean;
  /** Optional mid-thought self-interrupt hook (gated behind MID_THOUGHT_PIVOTS=off). */
  midThoughtPivot?: MidThoughtPivotOptions;
}

interface ReplyPivotState {
  readonly opts: MidThoughtPivotOptions;
  readonly tracker: MidThoughtPivotTracker;
  readonly clock: () => number;
  push1StartedAt: number | null;
  push2Flushed: boolean;
  push2FlushedAt: number | null;
  evaluated: boolean;
}

function createReplyPivotState(opts: MidThoughtPivotOptions | undefined): ReplyPivotState | null {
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

function applyMidThoughtPivot(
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

function markPivotPush(pivot: ReplyPivotState, isFirstPush: boolean): void {
  if (isFirstPush) {
    if (pivot.push1StartedAt === null) pivot.push1StartedAt = pivot.clock();
  } else if (!pivot.push2Flushed) {
    pivot.push2Flushed = true;
    pivot.push2FlushedAt = pivot.clock();
  }
}

function taste2SessionHook(sessionId: string | undefined):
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

async function readWithTimeout(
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

export function createContinuationTTS(opts: ContinuationOptions): NodeReadableStream<AudioFrame> {
  const { textStream, reply, sanitize, openingTags, emotion, toFrames, onFirstAudio, onError } =
    opts;
  const trimLead = opts.trimLeadSilence ?? leadSilenceTrimEnabled();
  const pivot = createReplyPivotState(opts.midThoughtPivot);
  // NAME_FALLING_INTONATION: an opening "Hey Seth, ..." becomes "Hey Seth." on its own piece.
  // NAME_FALLING_SPLIT: a held opening keeps the first-piece wait running from the LLM's text.
  let textIn: number | undefined;
  const reader = withFallingVocative(textStream, process.env, opts.callerName, {
    onText: (at) => (textIn ??= at),
    holdMs: opts.firstChunkWaitMs ?? FIRST_CHUNK_WAIT_MS,
  }).getReader();
  let cancelledByConsumer = false;
  let stopped = false;
  // Contexts in play order; the feed writes to the last one.
  const replies: ReplyStream[] = [reply];
  let current = reply;
  let feedDone = false;
  let wakeAudio: (() => void) | null = null;
  const notifyAudio = (): void => {
    wakeAudio?.();
    wakeAudio = null;
  };
  const cancelAll = (): void => {
    for (const r of replies) r.cancel();
  };
  const taste2 = taste2SessionHook(opts.sessionId);
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    cancelAll();
    notifyAudio();
    void reader.cancel().catch(() => undefined);
  };

  /** Cut the LLM text into sentences and push them as they complete. */
  const feed = async (): Promise<void> => {
    let buffer = '';
    let first = true;
    // Each sentence carries the emotion, speed and volume the reply's markup
    // gives it, from where it appears until it changes (the same semantics as
    // Cartesia inline tags). Only the first sentence used to keep its tags,
    // with emotion cut to a calm list: the humanization layer's pacing, softer
    // volume and emotional colour were written and then thrown away.
    const base = opts.baseSpeed ?? 1;
    let pushed = false;
    let heardText = false;
    let state: VoiceState = { speed: base, volume: 1 };
    const breakMs = opts.sentenceBreakMs ?? sentenceBreakMs();
    let afterSentence = false;
    const push = (raw: string): void => {
      if (stopped) return;
      const { text, prosody } = sanitize(raw);
      if (!text) return;
      const next: VoiceState = {
        speed: prosody.speed !== undefined ? scaleSpeed(base, prosody.speed) : state.speed,
        volume: prosody.volume ?? state.volume,
        emotion:
          stable(prosody.emotion) ??
          // The session emotion is the caller's mood: answer it (sad -> sympathetic),
          // and only where the opening words agree (Cartesia honours an emotion
          // only when it fits the transcript).
          (first && emotion
            ? decideEmotion({ sessionHint: emotion, openingText: text }).emotion
            : undefined) ??
          state.emotion,
      };
      const pivoted = !first && pivot ? applyMidThoughtPivot(pivot, current, state) : null;
      if (pivoted) ({ state, afterSentence } = pivoted);
      const shiftsEmotion =
        !first &&
        opts.openReply !== undefined &&
        next.emotion !== undefined &&
        next.emotion !== state.emotion;
      if (shiftsEmotion) {
        current.end();
        current = opts.openReply!();
        replies.push(current);
        notifyAudio();
      }
      // A new context starts from the defaults, so it gets the full state.
      const tags = first || shiftsEmotion ? openingTags(next) : voiceStateTags(state, next);
      // No second pause where the reply already opens this piece with its own break.
      const ownBreak = /^(?:<(?!break)[^>]*>)*<break/.test(`${tags}${text}`);
      const pause = afterSentence && breakMs > 0 && !ownBreak ? `<break time="${breakMs}ms"/>` : '';
      afterSentence = ENDS_SENTENCE.test(text);
      // Once per reply: the face takes the tone the voice opens with.
      if (first) sendReplyTone({ emotion: next.emotion, speed: next.speed }, opts.sessionId);
      first = false;
      state = next;
      // Pieces are joined verbatim, so keep a space between sentences.
      taste2?.append(text);
      current.push(`${pause}${tags}${text} `);
      if (pivot) markPivotPush(pivot, !pushed);
      if (!pushed) {
        pushed = true;
        opts.onStage?.('push');
      }
    };
    const sentence = firstSentenceWatch(() => opts.onStage?.('sentence'));
    const waitMs = opts.firstChunkWaitMs ?? FIRST_CHUNK_WAIT_MS;
    let pending: Promise<{ done: boolean; value?: string }> | undefined;
    let firstTextAt: number | undefined;
    let waitExpired = false;
    let vocativeGraceUsed = false;
    try {
      while (!stopped) {
        pending ??= reader.read();
        const next =
          first && buffer && firstTextAt !== undefined && !waitExpired
            ? await readWithTimeout(pending, firstTextAt + waitMs - Date.now())
            : await pending;
        if (stopped) break;
        if (next === WAIT_EXPIRED) {
          const end =
            findFirstWordEnd(buffer, MIN_FIRST_CHUNK) ??
            findFirstWordEnd(buffer, MIN_EXPIRED_FIRST_CHUNK);
          // Give a bare opening vocative ("Hey Seth, ") one bounded grace wait so the next word joins it.
          if (end !== null && !vocativeGraceUsed && isShortVocativeOpening(buffer.slice(0, end))) {
            vocativeGraceUsed = true;
            firstTextAt = Date.now() - Math.max(0, waitMs - Math.min(100, waitMs));
            continue;
          }
          waitExpired = true;
          if (end !== null) {
            push(buffer.slice(0, end));
            buffer = buffer.slice(end);
          }
          continue;
        }
        pending = undefined;
        const { done, value } = next;
        if (value) {
          if (!heardText) {
            heardText = true;
            firstTextAt = textIn ?? Date.now();
            opts.onStage?.('text');
          }
          buffer += value;
          sentence.add(value);
        }
        let end: number | null;
        while (
          !stopped &&
          (end = first
            ? findFirstChunkEnd(buffer, MIN_FIRST_CHUNK)
            : findChunkEnd(buffer, MIN_CHUNK)) !== null
        ) {
          push(buffer.slice(0, end));
          buffer = buffer.slice(end);
        }
        if (done) break;
      }
      if (buffer && !stopped) push(buffer);
      // A reply that ran to its end: its last words were its first sentence. A cut one has none.
      if (heardText && !stopped) sentence.end();
      if (!stopped) current.end();
    } catch (error) {
      if (!stopped) onError(error, 'text');
      cancelAll();
    } finally {
      pending?.catch(() => undefined);
      feedDone = true;
      notifyAudio();
      try {
        reader.releaseLock();
      } catch {
        /* already released */
      }
    }
  };

  return new ReadableStream<AudioFrame>({
    async start(controller) {
      const feeding = feed();
      let heardAudio = false;
      const timings = new ReplyWordTimings(
        opts.wordTimings ?? (flagOn('TTS_ALIGNED_TRANSCRIPT') || taste2 !== undefined),
        taste2?.observer
      );
      try {
        for (let i = 0; !stopped; i++) {
          while (i >= replies.length && !feedDone && !stopped) {
            await new Promise<void>((resolve) => {
              wakeAudio = resolve;
            });
          }
          if (stopped || i >= replies.length) break;
          timings.startContext();
          for await (const pcm of i === 0 && trimLead
            ? trimLeadingSilence(replies[i], 24000, timings.onTrimmed(onFirstAudio.trimmed))
            : replies[i]) {
            if (stopped) break;
            if (pcm.byteLength === 0) continue;
            if (!heardAudio) {
              heardAudio = true;
              await onFirstAudio.hold?.();
              if (stopped) break;
              onFirstAudio();
            }
            for (const frame of timings.frames(pcm, replies[i], toFrames))
              controller.enqueue(frame);
          }
          timings.addLate(replies[i]);
        }
        for (const f of timings.tail(heardAudio && !stopped, toFrames)) controller.enqueue(f);
      } catch (error) {
        onError(error, 'audio');
        stop();
      } finally {
        if (!feedDone || stopped) stop();
        await feeding;
        if (stopped) cancelAll();
        if (!cancelledByConsumer) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    },
    cancel() {
      // The listener stopped playback (the user interrupted): stop both sides.
      cancelledByConsumer = true;
      stop();
    },
  }) as NodeReadableStream<AudioFrame>;
}
