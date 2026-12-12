/**
 * The Speech Director on the live gateway path.
 *
 * `directSpeech()` wraps the Cartesia reply stream (and observes the raw LLM
 * text) for one spoken reply. With SPEECH_DIRECTOR off it returns the very
 * same objects, so the path is untouched. In shadow every push is forwarded
 * verbatim first and the plan is computed beside it; in live the pushes are
 * the Director's. Either way one aggregate line is logged per reply: counts,
 * the emotion and speed chosen, pause count and total, latency. Never text.
 *
 * Any Director error falls back to forwarding pushes verbatim for the rest
 * of the reply. A phrasing hold never lasts more than HOLD_RELEASE_MS: if no
 * new piece arrives by then, the held text goes to Cartesia anyway.
 *
 * @module speech/tts-gateway/director/reply-director
 */

import { readCallerProsody, type CallerProsody } from '../../audio-prosody/caller-prosody.js';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import { flagOn } from '../../../config/env-flag.js';
import { isProVoiceClone, voiceHonorsProsodyTags } from '../../../config/voice-capabilities.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { mergeReplyAudioPlan, setReplyAudioPlan } from '../../reply-audio-plan.js';
import type { ReplyStream } from '../providers/cartesia-reply-stream.js';
import { prosodyTags } from '../providers/cartesia.js';
import { LATE_NIGHT, voiceAttuneOn, type Delivery } from './attune.js';
import { DirectorEngine, emotionLift } from './engine.js';
import { createPostLaughWarmth } from './engine-tags.js';
import { ferniSpeedNudge, porchLightOn } from './ferni-energy.js';
import { personaLayer, restingToneTags } from './ferni-resting-voice.js';
import { carriedPace } from './key-phrase.js';
import { leverModes, speechDirectorMode } from './gate.js';
import { laughterGuard } from './heavy-laughter-guard.js';
import { deriveOntologyVoiceDirective } from './ontology-affect.js';
import { RawCues } from './raw-cues.js';
import { directorSessions, type DirectorSessions } from './session-state.js';
import type { DirectorMode, LeverModes, SpeechPlan, TurnContext } from './types.js';

const log = createLogger({ module: 'SpeechDirector' });

/** Longest a phrasing hold may keep text from Cartesia (review M5). */
export const HOLD_RELEASE_MS = 250;

/** Timer seam so tests can fire the hold release deterministically. */
export interface HoldTimer {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const realTimer: HoldTimer = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** The one log line per reply. Counts and decisions only, never text. */
export interface PlanSummary {
  mode: DirectorMode;
  levers: string;
  sessionId?: string;
  personaId?: string;
  pushesIn: number;
  pushesOut: number;
  segments: number;
  heldPhrases: number;
  normalizations: number;
  /** Mid-sentence "..." taken out (the measured cause of mid-sentence breaks). */
  ellipsesRemoved: number;
  /** Commas per 100 words in the planned text; each is a ~310 ms Sonic pause. */
  commasPer100Words: number;
  emotion?: string;
  emotionSource: string;
  /** How the reply answered the caller's voice: reason, speed nudge, tone (prosody-response.ts). */
  prosody: string;
  prosodyNudge: number;
  prosodyEmotion?: string;
  /** The caller's voice this turn vs their baseline, to calibrate the thresholds from real calls. */
  callerPitchRelSt?: number;
  callerEnergyRelDb?: number;
  callerRateRel?: number;
  callerWordsPerSec?: number;
  callerPitchSlope?: number;
  callerVoicedMs?: number;
  speed: number;
  /** VOICE_ATTUNE: the caller state answered and the reply's loudness (attune.ts). */
  attune?: string;
  volume?: number;
  ontologySoftened?: boolean;
  /** The caller layer's pace under the resting layers (attune.ts layerDelivery), when it differs. */
  relativeSpeed?: number;
  /** Pace/loudness after each layer, in order, when a resting layer applies: "persona 0.85/0.92 > ...". */
  layers?: string;
  /** Stage 2 tempo planned for this turn (a voice that ignores <speed>). */
  tempo?: number;
  /** Prosody tags were taken off every push (the voice ignores them). */
  tagsStripped: boolean;
  /** The opening breath/sigh decided (nonverbal lever not off), and why. */
  opening?: string;
  openingReason: string;
  /** Where [laughter] was added (or would be, in shadow). */
  laughter?: string;
  pauses: number;
  pauseMs: number;
  breaths: number;
  sighs: number;
  latencyUs: number;
  cancelled: boolean;
  failed: boolean;
}

/** A sound the director added to the reply, for whoever keeps track of them. */
export interface DirectorNonverbal {
  kind: 'laugh' | 'breath' | 'sigh';
  source: 'director';
  personaId?: string;
  /** Where in the reply, for a laugh. */
  where?: 'before' | 'after';
}

export interface DirectSpeechOptions {
  textStream: NodeReadableStream<string>;
  voiceId: string;
  sessionId?: string;
  personaId?: string;
  /** Session emotion hint. */
  emotion?: string;
  /** The turn being answered: the user's words (laughter cooldowns, nonverbal). */
  turnContext?: TurnContext;
  /** Per-reply id from gateway TTS (`reply-audio-id.ts`) keying the Stage 2 plan (review H2). */
  replyId?: string;
  /** Rapport 0-1 for the laughter rules (overrides turnContext.comfortLevel). */
  comfortLevel?: number;
  /** VOICED_REACTION_TRIGGERS: first-push smile continuity after sustained shared laughter. */
  postLaughWarmth?: boolean;
  env?: Record<string, string | undefined>;
  sessions?: DirectorSessions;
  onPlan?: (summary: PlanSummary, plan: SpeechPlan) => void;
  /** Live director nonverbals (`tts-wrapper.ts` points to quirk-log, QUIRK_AWARENESS). */
  onNonverbal?: (added: DirectorNonverbal) => void;
  /** Defaults to setTimeout; tests inject a manual timer. */
  holdTimer?: HoldTimer;
}

const describeLevers = (modes: LeverModes): string =>
  Object.entries(modes)
    .map(([lever, mode]) => `${lever}:${mode}`)
    .join(',');

function summarize(engine: DirectorEngine): Pick<PlanSummary, 'pauses' | 'pauseMs'> {
  let pauses = 0;
  let pauseMs = 0;
  for (const segment of engine.plan.segments) {
    for (const event of segment.rustEvents) {
      if (event.type !== 'pause') continue;
      pauses++;
      pauseMs += Number(event.params.durationMs) || 0;
    }
  }
  return { pauses, pauseMs };
}

class DirectedReply implements ReplyStream {
  private readonly engine: DirectorEngine;
  private elapsedNs = 0n;
  private failed = false;
  private done = false;
  private holdHandle: unknown = undefined;
  private planned = false;
  /** The engine's opening revision the plan last carried (one update per reply). */
  private plannedRevision = 0;
  private updated = false;
  private readonly stripProsody: boolean;
  private readonly warmth: (piece: string, baselineSpeed: number) => string;
  readonly takeWordTimings: ReplyStream['takeWordTimings'] = () =>
    this.inner.takeWordTimings?.() ?? [];

  constructor(
    private readonly inner: ReplyStream,
    private readonly mode: 'shadow' | 'live',
    private readonly modes: LeverModes,
    private readonly opts: DirectSpeechOptions,
    private readonly cues: RawCues
  ) {
    const sessions = opts.sessions ?? directorSessions;
    this.stripProsody = mode === 'live' && !voiceHonorsProsodyTags(opts.voiceId);
    const wantsWarmth = mode === 'live' && opts.postLaughWarmth === true;
    const warmthOn = wantsWarmth && flagOn('VOICED_REACTION_TRIGGERS', opts.env ?? process.env);
    this.warmth = createPostLaughWarmth(warmthOn, isProVoiceClone(opts.voiceId));
    const lift = emotionLift(opts, cues, modes); // EMOTION_LIFT (emotion-lift.ts)
    this.engine = new DirectorEngine({
      modes,
      voiceId: opts.voiceId,
      sessionHint: opts.emotion,
      carry: opts.sessionId ? sessions.get(opts.sessionId, opts.personaId) : { speed: 1 },
      cues,
      renderTags: restingToneTags(prosodyTags, opts.personaId, modes.emotion, opts.env, lift),
      lift,
      stripProsody: this.stripProsody,
      userText: opts.turnContext?.userRequest,
      callerProsody:
        opts.sessionId && modes.prosody !== 'off'
          ? readCallerProsody(opts.sessionId, wordCount(opts.turnContext?.userRequest))
          : undefined,
      ferniNudge: ferniSpeedNudge(opts.sessionId),
      attune: attuneContext(opts),
      ontologyDirective: deriveOntologyVoiceDirective(opts.turnContext?.ontologyAffect, opts.env),
      persona: personaLayer(opts.personaId, opts.env),
      lateNight: porchLightOn(opts.sessionId) ? LATE_NIGHT : undefined,
      personaId: opts.personaId,
      turnNumber: opts.turnContext?.turnNumber,
      playfulGate: opts.turnContext?.playfulGate,
      verifiedEmotionIntent: opts.turnContext?.verifiedEmotionIntent,
      comedicCadence: opts.sessionId ? sessions.getComedicBeatCadence(opts.sessionId) : undefined,
      env: opts.env,
      laughter: {
        sessionId: opts.sessionId,
        personaId: opts.personaId,
        turn: opts.turnContext?.turnNumber,
        userEmotion: opts.turnContext?.userEmotion?.primary,
        comfortLevel: opts.comfortLevel ?? opts.turnContext?.comfortLevel,
        teamVoices: flagOn('TEAM_VOICES', opts.env),
        lightTouch: flagOn('FERNI_LIGHT_TOUCH', opts.env),
        laughGate: opts.turnContext?.laughGate,
      },
    });
  }

  /** Hand this reply's Stage 2 plan to post-TTS once opening is decided. Never throws. */
  private planStage2(): void {
    if (this.planned || this.mode !== 'live' || this.failed || !this.engine.decided) return;
    this.planned = true;
    this.plannedRevision = this.engine.openingRevision;
    try {
      const plan = this.engine.audioPlan();
      if (plan) setReplyAudioPlan(this.opts.sessionId, this.opts.replyId, plan);
    } catch (error) {
      log.warn({ err: String(error), sessionId: this.opts.sessionId }, 'Stage 2 plan failed');
    }
  }

  /** Merge a late opening or comedic beat into the pending Stage 2 plan. */
  private updateStage2(forceBeat = false): void {
    if (!this.planned || this.mode !== 'live' || this.failed) return;
    const lateOpening = !this.updated && this.engine.openingRevision !== this.plannedRevision;
    const lateBeat = forceBeat && this.engine.comedicBeat !== undefined;
    if (!lateOpening && !lateBeat) return;
    if (lateOpening) this.updated = true;
    try {
      const plan = this.engine.audioPlan();
      if (plan) mergeReplyAudioPlan(this.opts.sessionId, this.opts.replyId, plan);
    } catch (error) {
      log.warn(
        { err: String(error), sessionId: this.opts.sessionId },
        'Stage 2 plan update failed'
      );
    }
  }

  private pushInner(piece: string): void {
    this.inner.push(this.warmth(piece, this.engine.speed));
  }

  /** Run Director work, timing it; on error stop directing this reply. */
  private direct(work: () => string[]): string[] | null {
    if (this.failed) return null;
    const start = process.hrtime.bigint();
    try {
      return work();
    } catch (error) {
      this.fail(error);
      return null;
    } finally {
      this.elapsedNs += process.hrtime.bigint() - start;
    }
  }

  /** Stop directing this reply; logged once. */
  private fail(error: unknown): void {
    if (!this.failed) {
      log.warn({ err: String(error), sessionId: this.opts.sessionId }, 'Speech director failed');
    }
    this.failed = true;
  }

  push(text: string): void {
    if (this.done) return;
    if (this.mode === 'shadow') {
      this.inner.push(text);
      this.direct(() => this.engine.take(text));
      return;
    }
    const out = this.direct(() => this.engine.take(text));
    if (out === null) {
      this.stopHoldTimer();
      for (const held of this.engine.releaseHeld()) this.inner.push(held);
      this.inner.push(text);
      return;
    }
    this.planStage2();
    this.updateStage2();
    for (const piece of out) this.pushInner(piece);
    // A new hold starts when nothing was held or this push released the last one.
    if (!this.engine.holding) this.stopHoldTimer();
    else if (out.length > 0 || this.holdHandle === undefined) this.startHoldTimer();
  }

  end(): void {
    if (this.done) return;
    this.stopHoldTimer();
    const rest = this.direct(() => this.engine.finish()) ?? this.engine.releaseHeld();
    this.planStage2();
    this.updateStage2(true);
    if (this.mode === 'live') for (const piece of rest) this.pushInner(piece);
    this.report(false);
    this.inner.end();
  }

  cancel(): void {
    this.stopHoldTimer();
    if (!this.done) this.report(true);
    this.inner.cancel();
  }

  private get timer(): HoldTimer {
    return this.opts.holdTimer ?? realTimer;
  }

  private startHoldTimer(): void {
    this.stopHoldTimer();
    this.holdHandle = this.timer.set(() => this.releaseHold(), HOLD_RELEASE_MS);
  }

  private stopHoldTimer(): void {
    if (this.holdHandle === undefined) return;
    this.timer.clear(this.holdHandle);
    this.holdHandle = undefined;
  }

  /** No new piece within HOLD_RELEASE_MS: release held text to Cartesia; never throw from the timer. */
  private releaseHold(): void {
    this.holdHandle = undefined;
    if (this.done || this.failed || this.mode !== 'live') return;
    let pending: string[] = [];
    try {
      pending = this.direct(() => this.engine.releaseHold()) ?? this.engine.releaseHeld();
      while (pending.length > 0) {
        const piece = pending[0];
        pending = pending.slice(1);
        this.pushInner(piece);
      }
    } catch (error) {
      this.fail(error);
      for (const piece of [...pending, ...this.engine.releaseHeld()]) {
        try {
          this.inner.push(piece);
        } catch {
          // The reply stream itself is broken; end() or cancel() will report it.
        }
      }
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<ArrayBuffer> {
    return this.inner[Symbol.asyncIterator]();
  }

  private report(cancelled: boolean): void {
    this.done = true;
    const { engine, opts } = this;
    const summary: PlanSummary = {
      mode: this.mode,
      levers: describeLevers(this.modes),
      sessionId: opts.sessionId,
      personaId: opts.personaId,
      pushesIn: engine.stats.pushesIn,
      pushesOut: engine.stats.pushesOut,
      segments: engine.plan.segments.length,
      heldPhrases: engine.stats.held,
      normalizations: engine.stats.normalizations,
      ellipsesRemoved: engine.stats.ellipsesRemoved,
      commasPer100Words: engine.stats.words
        ? Math.round((engine.stats.commas / engine.stats.words) * 1000) / 10
        : 0,
      emotion: engine.emotion.emotion,
      emotionSource: engine.emotion.source,
      prosody: engine.prosody.reason,
      prosodyNudge: engine.prosody.speedNudge,
      prosodyEmotion: engine.prosody.emotion,
      ...callerReading(engine.callerProsody),
      speed: engine.speed,
      attune: engine.attunement?.state,
      volume:
        engine.attunement?.volume ?? (engine.replyVolume === 1 ? undefined : engine.replyVolume),
      ...(engine.replyVolume < 1 &&
        opts.turnContext?.ontologyAffect &&
        flagOn('ONTOLOGY_COMPOUNDING_WIRES', opts.env) && { ontologySoftened: true }),
      ...layered(engine.delivery),
      tempo: engine.tempo,
      tagsStripped: this.stripProsody,
      opening: engine.opening.opening?.kind,
      openingReason: engine.opening.reason,
      laughter: engine.laughter,
      ...summarize(engine),
      breaths: engine.stats.breaths,
      sighs: engine.stats.sighs,
      latencyUs: Math.round(Number(this.elapsedNs + this.cues.elapsedNs) / 100) / 10,
      cancelled,
      failed: this.failed,
    };
    if (opts.sessionId && engine.stats.pushesIn > 0) {
      const store = opts.sessions ?? directorSessions;
      store.update(opts.sessionId, opts.personaId, {
        emotion: engine.directorEmotion ?? engine.emotion.emotion,
        ...carriedPace(engine),
        ...engine.nonverbalCarry(),
      });
      store.updateComedicBeatCadence(opts.sessionId, engine.comedicCadence);
    }
    // LAUGH_CAP: a laugh the Director voiced is one of the call's laughs.
    if (engine.laughter && this.modes.laughter === 'live') opts.turnContext?.laughGate?.laughed();
    this.recordNonverbals(cancelled);
    if (opts.onPlan) opts.onPlan(summary, engine.plan);
    else log.info(summary, 'Speech director plan');
  }

  /** The laugh and opening breath/sigh added (live levers), to opts.onNonverbal: never in the history. */
  private recordNonverbals(cancelled: boolean): void {
    const { engine, opts } = this;
    const report = opts.onNonverbal;
    if (!report || this.mode !== 'live') return;
    const at = { source: 'director' as const, personaId: opts.personaId };
    const added: DirectorNonverbal[] = [];
    const opening = engine.opening.opening;
    if (opening && this.modes.nonverbal === 'live') added.push({ ...at, kind: opening.kind });
    const laugh = engine.laughter;
    if (laugh && this.modes.laughter === 'live' && !(cancelled && laugh === 'after')) {
      added.push({ ...at, kind: 'laugh', where: laugh });
    }
    try {
      for (const n of added) report(n);
    } catch (err) {
      // The caller's bookkeeping must never cost the reply its plan.
      log.warn({ err: String(err), sessionId: opts.sessionId }, 'onNonverbal failed');
    }
  }
}

/**
 * Put the Director between continuation-tts and the Cartesia reply stream.
 * Off: returns `reply` and `opts.textStream` unchanged (the same objects).
 */
export function directSpeech(
  reply: ReplyStream,
  opts: DirectSpeechOptions
): { reply: ReplyStream; textStream: NodeReadableStream<string> } {
  const mode = speechDirectorMode(opts.env);
  if (mode === 'off') return { reply, textStream: opts.textStream };

  const cues = new RawCues();
  // The raw text, read by cues; on a heavy moment with no laugh the model wrote.
  const textStream = opts.textStream.pipeThrough(laughterGuard(opts, cues));
  const directed = new DirectedReply(reply, mode, leverModes(opts.env), opts, cues);
  return { reply: directed, textStream };
}

/** The caller's mood for attunement, when VOICE_ATTUNE is on (attune.ts). */
function attuneContext(opts: DirectSpeechOptions): { userEmotion?: string } | undefined {
  return voiceAttuneOn(opts.env)
    ? { userEmotion: opts.turnContext?.userEmotion?.primary }
    : undefined;
}

/** Words in what the caller said, for their speaking rate. */
function wordCount(text: string | undefined): number | undefined {
  const n = text?.trim().split(/\s+/).filter(Boolean).length ?? 0;
  return n > 0 ? n : undefined;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The layered delivery for the plan log, only when a resting layer (persona, late night) applies. */
function layered(d: Delivery | undefined): Partial<PlanSummary> {
  if (!d || d.trace.length < 2) return {};
  const layers = d.trace.map((t) => `${t.layer} ${t.speed}/${t.volume}`).join(' > ');
  return { layers, relativeSpeed: d.relativeSpeed === d.speed ? undefined : d.relativeSpeed };
}

/** The raw reading behind the prosody decision, rounded for the plan log. */
function callerReading(p: CallerProsody | undefined): Partial<PlanSummary> {
  if (!p) return {};
  return {
    callerPitchRelSt: round1(p.pitchRelSt),
    callerEnergyRelDb: round1(p.energyRelDb),
    callerRateRel: Math.round(p.rateRel * 100) / 100,
    callerWordsPerSec: p.wordsPerSec === undefined ? undefined : round1(p.wordsPerSec),
    callerPitchSlope: round1(p.pitchSlopeStPerS),
    callerVoicedMs: p.voicedMs,
  };
}
