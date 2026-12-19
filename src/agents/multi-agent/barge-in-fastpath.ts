/**
 * Stop Ferni as soon as the caller is clearly interrupting.
 *
 * LiveKit's adaptive barge-in model tells a real interruption from a
 * backchannel well (dev, 2026-09-30: "mm-hmm"/"yeah" scored 0.22-0.64 and
 * were let through; "Wait, sorry, hold on..." scored 0.66-0.81) but slowly:
 * it took 1.5-2.9 s to decide on the real interruptions, so Ferni talked over
 * the caller for 2-3 s. A person stops within about half a second.
 *
 * The fast path people use: someone who keeps talking over you for most of a
 * second is taking the floor; "mm-hmm" and "yeah" are over in about half
 * that. So while Ferni speaks, the caller's voice activity running
 * continuously for SUSTAINED_SPEECH_MS interrupts. (A transcript rule was
 * tried first: Ink-2's first interim word arrived only after the model had
 * already decided, 1.6 s in, so it never fired. It stays as a backstop, with
 * an echo guard: words that are mostly Ferni's own, picked up by a
 * speakerphone mic, don't count.)
 *
 * BARGE_IN_SOFT_PAUSE=on pauses Ferni there instead and cuts the reply only
 * once words or the barge-in model confirm it (barge-in-soft-pause.ts).
 *
 * @module agents/multi-agent/barge-in-fastpath
 */

import { withoutTag } from '../group-conversation/turn-label.js';
import type { OverlapArbiterDecision, OverlapSignal } from '../../speech/turn-taking/index.js';
import { createAcousticOverlapBridge } from './barge-in-acoustic.js';
import type { SoftPause } from './barge-in-soft-pause.js';
import { duplexFastYieldOn, fastYieldMinWords } from './duplex-fast-yield.js';

/** Words that on their own signal "go on", not "stop". */
const BACKCHANNEL_WORDS = new Set([
  'mm',
  'mmm',
  'mhm',
  'mmhm',
  'mmhmm',
  'hmm',
  'hm',
  'uh',
  'huh',
  'uhhuh',
  'um',
  'yeah',
  'yep',
  'yup',
  'yes',
  'ya',
  'ok',
  'okay',
  'right',
  'sure',
  'totally',
  'exactly',
  'wow',
  'oh',
  'ah',
  'aha',
  'cool',
  'nice',
  'true',
  'alright',
  'really',
  'ha',
  'haha',
  'lol',
  'gotcha',
  'got',
  'it',
  'i',
  'see',
  'agreed',
]);

export const MIN_INTERRUPT_WORDS = 3;
/**
 * Continuous caller speech over Ferni that counts as taking the floor, as
 * the voice detector reports it: speech plus its 350 ms end-of-speech
 * hangover (agent-setup.ts). Backchannels measured 0.40-0.52 s spoken
 * (<= 0.87 s reported); at 700 ms a 0.45 s "uh-huh" fired (dev, 2026-09-30).
 */
export const SUSTAINED_SPEECH_MS = 950;
/**
 * Words that confirm a soft pause: one real word (not a backchannel, not
 * Ferni's echo). Three would rarely arrive inside the confirmation window.
 */
export const SOFT_PAUSE_CONFIRM_WORDS = 1;
/** After a soft pause resumes, the transcript backstop needs only two words this long. */
export const POST_RESUME_BACKSTOP_MS = 1500;
export const POST_RESUME_MIN_WORDS = 2;
/** A paused output still held this long past window + grace is resumed regardless. */
export const SOFT_PAUSE_WATCHDOG_EXTRA_MS = 1000;

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/-/g, '')
    .split(/[^a-z']+/)
    .map((w) => w.replace(/'/g, ''))
    .filter(Boolean);
}

/**
 * A hummed "mm-hmm" in any spelling: STT writes it as "M M M.", "Mhmm",
 * "Hmmm"... (Ink-2 gave "M M M." for every mm-hmm in 3 dev talk-over calls,
 * 2026-10-04). Only m's and h's, so "mom" or "uh-uh" (a no) never match.
 */
const HUMMED = /^(?:m+h*m*|h+m+)$/;

export function isBackchannel(ws: string[]): boolean {
  return ws.length > 0 && ws.every((w) => BACKCHANNEL_WORDS.has(w) || HUMMED.test(w));
}

/**
 * Make the patched LiveKit (BACKCHANNEL_KEEPS_PAUSE / BACKCHANNEL_NOT_A_TURN in
 * patches/@livekit__agents@1.11.1.patch) use this list: the patch had its own,
 * without "aha", "alright", "got it" or "I see", so those cut Ferni off.
 */
export function installBackchannelHook(): void {
  (globalThis as { __FERNI_IS_BACKCHANNEL?: (text: string) => boolean }).__FERNI_IS_BACKCHANNEL = (
    text
  ) => {
    const ws = words(withoutTag(text)); // `[unclear] mm` is still a backchannel
    return ws.length <= 4 && isBackchannel(ws);
  };
}

/** Mostly Ferni's own current words: the caller's mic hearing Ferni. */
export function looksLikeEcho(ws: string[], spokenText: string): boolean {
  if (ws.length === 0 || !spokenText) return false;
  const spoken = new Set(words(spokenText));
  const shared = ws.filter((w) => spoken.has(w)).length;
  return shared / ws.length >= 0.8;
}

export function shouldInterrupt(p: {
  transcript: string;
  agentSpeaking: boolean;
  spokenText: string;
  minWords?: number;
}): boolean {
  if (!p.agentSpeaking) return false;
  const ws = words(p.transcript);
  if (ws.length < (p.minWords ?? MIN_INTERRUPT_WORDS)) return false;
  if (isBackchannel(ws)) return false;
  return !looksLikeEcho(ws, p.spokenText);
}

export interface BargeInFastPath {
  onTranscript(event: unknown): void;
  onAgentState(event: unknown): void;
  /** The caller's voice activity (user_state_changed). */
  onUserState(event: unknown): void;
  /** Live VAD/acoustic overlap signal (vadSpeechProb, snrDb, onsetDurationMs, modelInterruptProb). */
  onVadSignal(event: unknown): void;
  /** Text as it is spoken (captions), for the echo guard. */
  onSpokenText(chunk: string): void;
  /** The barge-in model's verdict on an overlap (BARGE_IN_DECISION). */
  onOverlapDecision(event: unknown): void;
}

/**
 * SOFT_PAUSE_CUT_DROPS_HELD: the cut reply's held audio goes now, not after LiveKit's 2 s wait.
 * A throw is logged by name only (never its message) and the cut goes on as without the flag.
 */
function dropCutSafely(soft: SoftPause): void {
  try {
    soft.dropCut?.();
  } catch (error) {
    soft.log?.({ event: 'drop-failed', error: error instanceof Error ? error.name : typeof error });
  }
}

function trySoftPause(soft: SoftPause | undefined): boolean {
  try {
    return soft?.pause() === true;
  } catch (error) {
    soft?.log?.({ event: 'pause-failed', error: String(error) });
    return false; // the fast path cuts the reply, as without the flag
  }
}

function handleLegacyTranscript(p: {
  transcript: string;
  agentSpeaking: boolean;
  spokenText: string;
  resumedAt: number | undefined;
  pending: { heard: string } | undefined;
  decide: (outcome: 'interrupted' | 'resumed', fields: Record<string, unknown>) => void;
  fire: (fields: Record<string, unknown>) => void;
}): void {
  if (p.pending) {
    const ws = words(p.transcript);
    const confirm = { transcript: p.transcript, agentSpeaking: true, spokenText: p.spokenText };
    if (shouldInterrupt({ ...confirm, minWords: SOFT_PAUSE_CONFIRM_WORDS })) {
      p.decide('interrupted', { why: 'words', words: ws.length });
    } else if (ws.length > 0) {
      p.pending.heard = isBackchannel(ws) ? 'backchannel' : 'echo';
    }
    return;
  }
  const justResumed =
    p.resumedAt !== undefined && Date.now() - p.resumedAt < POST_RESUME_BACKSTOP_MS;
  const baseMinWords = justResumed ? POST_RESUME_MIN_WORDS : MIN_INTERRUPT_WORDS;
  const transcriptWords = words(p.transcript);
  const minWords = fastYieldMinWords(transcriptWords, baseMinWords);
  if (
    !shouldInterrupt({
      transcript: p.transcript,
      agentSpeaking: p.agentSpeaking,
      spokenText: p.spokenText,
      minWords,
    })
  )
    return;
  const extra = minWords !== MIN_INTERRUPT_WORDS ? { minWords } : {};
  p.fire({ reason: 'transcript', words: transcriptWords.length, chars: p.transcript.length, ...extra }); // prettier-ignore
}

function releaseSoftAudio(soft: SoftPause | undefined): void {
  try {
    soft?.resume();
  } catch (error) {
    soft?.log?.({ event: 'resume-failed', error: String(error) });
  }
}

function tryCutReply(interrupt: () => boolean | void): boolean {
  try {
    return interrupt() !== false;
  } catch {
    return false;
  }
}

export function createBargeInFastPath(deps: {
  /** Cut the reply; false (or a throw) when it could not be cut. */
  interrupt: () => boolean | void;
  log?: (fields: Record<string, unknown>) => void;
  sustainedSpeechMs?: number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (t: ReturnType<typeof setTimeout>) => void;
  /** BARGE_IN_SOFT_PAUSE=on: sustained speech pauses Ferni until confirmed. */
  softPause?: SoftPause;
  classifyOverlap?: (signal: OverlapSignal) => OverlapArbiterDecision;
  /** FULL_DUPLEX_OVERLAP_ARBITER=on: hold floor / resume ResumeBufferOutput on non-interrupt overlap. */
  onHoldFloor?: (decision: OverlapArbiterDecision) => void;
  /** TASTE2_BOUNDARY_TRUNCATION=on: record exact delivered audio boundary before interrupt clears buffer. */
  onInterruptBoundary?: (decision?: OverlapArbiterDecision) => void;
  /** The words of a transcript without its group call turn label (turn-label.ts). */
  unlabel: (transcript: string) => string;
}): BargeInFastPath {
  const setTimer = deps.setTimer ?? setTimeout;
  const clearTimer = deps.clearTimer ?? clearTimeout;
  let agentSpeaking = false;
  let callerSpeaking = false;
  let overlapStartedAt: number | undefined;
  let spokenText = '';
  let firedThisReply = false;
  let boundaryRecordedThisReply = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soft = deps.softPause;
  let pausedThisReply = false;
  /** Ferni's audio is paused by us (until resumed, or the cut reply ends). */
  let outputHeld = false;
  let pending:
    | { at: number; heard: string; timer?: ReturnType<typeof setTimeout>; vadEndAt?: number }
    | undefined;
  let resumedAt: number | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const recordBoundaryOnce = (d?: OverlapArbiterDecision): void => {
    if (!boundaryRecordedThisReply) {
      boundaryRecordedThisReply = true;
      deps.onInterruptBoundary?.(d);
    }
  };
  const stopTimer = (): void => {
    overlapStartedAt = undefined;
    if (timer) clearTimer(timer);
    timer = undefined;
  };
  /** Logs counts and enums only: never what the caller said (text logs are lengths only). */
  const fire = (fields: Record<string, unknown>): void => {
    if (firedThisReply) return;
    firedThisReply = true;
    stopTimer();
    recordBoundaryOnce();
    deps.log?.(fields);
    deps.interrupt();
  };
  const stopWatchdog = (): void => {
    if (watchdog) clearTimer(watchdog);
    watchdog = undefined;
  };
  /** Give Ferni's audio back. A throw is logged, never let into a timer or LiveKit's emit. */
  const release = (): void => {
    outputHeld = false;
    stopWatchdog();
    releaseSoftAudio(soft);
  };
  const decide = (outcome: 'interrupted' | 'resumed', fields: Record<string, unknown>): void => {
    if (!pending || !soft) return;
    if (pending.timer) clearTimer(pending.timer);
    const pausedMs = Date.now() - pending.at;
    pending = undefined;
    if (outcome === 'interrupted') {
      firedThisReply = true;
      recordBoundaryOnce();
      // The output stays paused until the cut reply ends (releaseOutput).
      if (tryCutReply(deps.interrupt)) {
        soft.log?.({ outcome, ...fields, pausedMs });
        // SOFT_PAUSE_ONE_OUTCOME: the watchdog would play the cut reply's held frame (#3857).
        if (soft.oneOutcome) stopWatchdog();
        dropCutSafely(soft);
        return;
      }
      // An uninterruptible reply would otherwise stay paused, and "speaking", for good.
      soft.log?.({ outcome: 'resumed', why: 'cut-failed', confirmedBy: fields.why, pausedMs });
      release();
      return;
    }
    soft.log?.({ outcome, ...fields, pausedMs });
    resumedAt = Date.now();
    release();
  };
  /**
   * Resume at the window's end, or, if the caller went quiet, at the later of
   * that and the STT grace's end (never past both summed). A caller who never
   * goes quiet is usually steady room noise: don't hold Ferni silent past the
   * window; a real interruption's late words still cut via the post-resume backstop.
   */
  const scheduleResume = (): void => {
    if (!pending || !soft) return;
    if (pending.timer) clearTimer(pending.timer);
    const windowEnd = pending.at + soft.confirmMs;
    const cap = windowEnd + soft.graceMs;
    const { vadEndAt } = pending;
    const graceEnd = vadEndAt === undefined ? windowEnd : vadEndAt + soft.graceMs;
    const after = graceEnd > windowEnd ? 'grace' : 'window';
    const ms = Math.min(cap, Math.max(windowEnd, graceEnd)) - Date.now();
    pending.timer = setTimer(
      () => {
        if (duplexFastYieldOn() && callerSpeaking && pending?.heard === 'no-words')
          decide('interrupted', { why: 'sustained-active' });
        else decide('resumed', { why: pending?.heard, after });
      },
      Math.max(0, ms)
    );
  };
  const softPause = (): boolean => {
    if (!soft || !trySoftPause(soft)) return false;
    pausedThisReply = true;
    outputHeld = true;
    const at = Date.now();
    pending = { at, heard: 'no-words' };
    scheduleResume();
    stopWatchdog();
    watchdog = setTimer(
      () => {
        watchdog = undefined;
        if (!outputHeld) return;
        if (pending?.timer) clearTimer(pending.timer);
        pending = undefined;
        soft.log?.({ outcome: 'resumed', why: 'watchdog', pausedMs: Date.now() - at });
        release();
      },
      soft.confirmMs + soft.graceMs + SOFT_PAUSE_WATCHDOG_EXTRA_MS
    );
    return true;
  };
  const armIfOverlapping = (): void => {
    if (!agentSpeaking || !callerSpeaking) return;
    overlapStartedAt ??= Date.now();
    if (timer || firedThisReply || pausedThisReply) return;
    const ms = deps.sustainedSpeechMs ?? SUSTAINED_SPEECH_MS;
    timer = setTimer(() => {
      timer = undefined;
      if (agentSpeaking && callerSpeaking && !softPause()) fire({ reason: 'sustained-speech', ms });
    }, ms);
  };
  const releaseOutput = (): void => {
    if (pending) decide('resumed', { why: pending.heard, after: 'agent-stopped' });
    if (outputHeld) release();
  };
  const acoustic = createAcousticOverlapBridge({
    classify: deps.classifyOverlap,
    active: () => Boolean(deps.classifyOverlap && (agentSpeaking || pending) && !firedThisReply),
    snapshot: () => ({ spokenText, overlapStartedAt, pending }),
    wordCount: (t) => words(t).length,
    decide,
    fire,
    onHoldFloor: deps.onHoldFloor,
    onInterruptBoundary: recordBoundaryOnce,
  });
  return {
    onAgentState(event) {
      const speaking = (event as { newState?: string })?.newState === 'speaking';
      if (speaking && !agentSpeaking) {
        [spokenText, firedThisReply, boundaryRecordedThisReply, pausedThisReply, resumedAt] = ['', false, false, false, undefined]; // prettier-ignore
        acoustic.reset();
      }
      agentSpeaking = speaking;
      if (agentSpeaking) armIfOverlapping();
      else {
        stopTimer();
        acoustic.reset();
        releaseOutput();
      }
    },
    onUserState(event) {
      const wasCallerSpeaking = callerSpeaking;
      callerSpeaking = (event as { newState?: string })?.newState === 'speaking';
      if (!wasCallerSpeaking && callerSpeaking) acoustic.reset();
      if (pending) {
        pending.vadEndAt = callerSpeaking ? undefined : Date.now();
        scheduleResume();
      }
      if (callerSpeaking) {
        armIfOverlapping();
        acoustic.onUserState(event, true);
      } else {
        stopTimer();
        if (!pending) acoustic.reset();
      }
    },
    onVadSignal: (event) => {
      if (!firedThisReply)
        acoustic.onVadSignal(event, callerSpeaking, () => {
          if (agentSpeaking && overlapStartedAt === undefined) overlapStartedAt = Date.now();
        });
    },
    onSpokenText: (chunk) => {
      spokenText = `${spokenText} ${chunk}`.slice(-600);
    },
    onOverlapDecision: (event) => acoustic.onOverlapDecision(event),
    onTranscript(event) {
      if (firedThisReply) return;
      const transcript = deps.unlabel((event as { transcript?: string })?.transcript ?? '');
      if (acoustic.onTranscript(event, transcript)) return;
      handleLegacyTranscript({ transcript, agentSpeaking, spokenText, resumedAt, pending, decide, fire }); // prettier-ignore
    },
  };
}

const registry = new WeakMap<object, BargeInFastPath>();

export function setBargeInFastPath(session: object, fastPath: BargeInFastPath): void {
  registry.set(session, fastPath);
}

export function getBargeInFastPath(session: object | undefined): BargeInFastPath | undefined {
  return session ? registry.get(session) : undefined;
}
