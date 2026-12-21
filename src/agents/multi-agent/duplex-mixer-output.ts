/** LiveKit `voice.AudioOutput` sink for `DUPLEX_AUDIO_MIXER` + living-audio overlays. @module agents/multi-agent/duplex-mixer-output */

import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import type { Env } from '../../config/env-flag.js';
import { getSessionBoundaryLedger } from '../../speech/turn-taking/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { currentReplyInterruptible } from './barge-in-soft-pause.js';
import type { HardFlushBoundaryCommitResult } from './direct-rust-webrtc-output.js';
import {
  applyLivingOutputOverlaysInPlace,
  livingSceneGainForSession,
  updateSessionProsodyServo,
} from './duplex-living-dsp.js';
import {
  FAST_BARGE_IN_THRESHOLDS,
  executeFastBargeInFlush,
  maybeApplyDeepDuck,
  resolveBargeInConfirmMs,
  scalePcmWithRamp,
} from './duplex-barge-in-flush.js';
import {
  createFastYieldAcousticTracker,
  drainOutputQueueBeforeClear,
  duplexFastYieldOn,
  evaluateAcousticYieldConfirm,
  type HardFlushBoundaryContext,
} from './duplex-fast-yield.js';
import { getSessionBinaryMediaPlaneClient } from './frontier-voice-runtime.js';
import type { HumanAudioPlane } from './human-audio-plane.js';
import { isPlayoutClockRefActive } from './self-voice-gate/playout-ref-sync.js';
import type { PersonaAcousticFilter } from './persona-acoustic-signature.js';
import {
  polishSpeculativeSonicOnset,
  resetSpeculativeSonicTurn,
} from './speculative-sonic-pregen.js';

const log = createLogger({ module: 'DuplexMixerOutput' });

const DUCK_ONSET_MS = 80;
const QUIET_RELEASE_MS = 280;
const GENUINE_SPEECH_THRESHOLD = 0.65;
const MIN_VOICE_RMS_DB = -38;
const MIN_FRICATIVE_RMS_DB = -42;
const MIN_FRICATIVE_ZCR = 0.14;
const MIN_INTERRUPT_CONFIRM_MS = 580;
const INTERRUPT_COOLDOWN_MS = 600;
const RAMP_MS = 20;
const DUCK_LINEAR_GAIN = 0.398; // -8 dB

interface LiveSessionLike {
  agentState?: string;
  interrupt?: (options?: { force?: boolean }) => unknown;
  output?: { audio: voice.AudioOutput | null };
}

/** `voice.AudioOutput` wrapper applying 40 ms duck ramps, entrainment, and living-audio overlays. */
export class DuplexMixerOutput extends voice.AudioOutput {
  private currentGain = 1.0;
  private targetGain = 1.0;
  private yieldedAtMs = 0;
  private emittedPlaybackMs = 0;
  private lastHardFlushBoundary: HardFlushBoundaryCommitResult | undefined;
  constructor(
    private readonly inner: voice.AudioOutput,
    private readonly plane: HumanAudioPlane,
    private readonly personaFilter: PersonaAcousticFilter | null = null,
    private readonly sessionId?: string
  ) {
    super(inner.sampleRate, inner, { pause: inner.canPause });
  }

  private applyEnvelope(frame: AudioFrame): AudioFrame {
    const entDb = this.plane.flags.vocalEntrainment
      ? (this.plane.perception?.getLatestReport()?.entrainment.gainTrimDb ?? 0)
      : 0;
    const entGain =
      Math.pow(10, Math.max(-5, Math.min(2.5, entDb)) / 20) *
      livingSceneGainForSession(this.sessionId);
    const needRamp = Math.abs(this.currentGain - this.targetGain) > 1e-4;
    const unity = !needRamp && Math.abs(this.currentGain * entGain - 1.0) < 1e-3;
    if (unity && !this.personaFilter && !this.sessionId) return frame;

    const sr = Math.max(1, frame.sampleRate);
    const ch = Math.max(1, frame.channels);
    const out = new Int16Array(frame.data.length);
    if (unity) out.set(frame.data);
    else {
      this.currentGain = scalePcmWithRamp({
        src: frame.data,
        out,
        samplesPerCh: frame.samplesPerChannel,
        channels: ch,
        step: 1 / Math.max(1, (RAMP_MS * sr) / 1000),
        currentGain: this.currentGain,
        targetGain: this.targetGain,
        entGain,
      });
    }
    this.personaFilter?.processInPlace(out, sr, ch);
    applyLivingOutputOverlaysInPlace(out, ch, this.sessionId);
    return new AudioFrame(out, frame.sampleRate, frame.channels, frame.samplesPerChannel);
  }

  private syncBinaryMediaPlaneFrame(shaped: AudioFrame, isReplyStart: boolean): void {
    if (!this.sessionId) return;
    const bin = getSessionBinaryMediaPlaneClient(this.sessionId);
    if (!bin) return;
    if (isReplyStart) void bin.beginReply().catch(() => undefined);
    void bin.pushSpeechPcm(shaped.data).catch(() => undefined);
  }

  private flushBinaryMediaPlane(): void {
    if (!this.sessionId) return;
    const bin = getSessionBinaryMediaPlaneClient(this.sessionId);
    if (bin) void bin.immediateHardCut().catch(() => undefined);
  }

  async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    this.lastHardFlushBoundary = undefined;
    if (this.yieldedAtMs > 0 && Date.now() - this.yieldedAtMs >= 500) {
      this.targetGain = 1.0;
      this.currentGain = 1.0;
      this.yieldedAtMs = 0;
    }
    const shaped = this.applyEnvelope(polishSpeculativeSonicOnset(this.sessionId, frame));
    this.syncBinaryMediaPlaneFrame(shaped, this.emittedPlaybackMs === 0);
    if (!isPlayoutClockRefActive(this.plane)) {
      this.plane.pushReferenceFrame(shaped);
    }
    await this.inner.captureFrame(shaped);
    const frameDurationMs =
      frame.sampleRate > 0 ? (frame.samplesPerChannel / frame.sampleRate) * 1000 : 0;
    if (Number.isFinite(frameDurationMs) && frameDurationMs > 0) {
      this.emittedPlaybackMs += frameDurationMs;
    }
  }

  flush(): void {
    super.flush();
    this.inner.flush();
  }

  pause(): void {
    this.targetGain = DUCK_LINEAR_GAIN;
    this.plane.setOverlapState('uncertain_overlap');
    this.inner.pause();
  }

  resume(): void {
    this.targetGain = 1.0;
    this.plane.setOverlapState('clear');
    this.inner.resume();
  }

  private flushBoundaryContext(): HardFlushBoundaryContext {
    const ledger = getSessionBoundaryLedger(this.sessionId);
    const emitted = this.emittedPlaybackMs;
    return {
      ...(ledger ? { ledger } : {}),
      ...(this.sessionId !== undefined ? { sessionId: this.sessionId } : {}),
      ...(emitted > 0 ? { emittedPlaybackMs: emitted } : {}),
      onBoundaryCommitted: (result) => {
        this.lastHardFlushBoundary = result;
      },
    };
  }

  getLastHardFlushBoundary(): HardFlushBoundaryCommitResult | undefined {
    return this.lastHardFlushBoundary;
  }

  clearBuffer(env: Env = process.env): void {
    resetSpeculativeSonicTurn(this.sessionId);
    const followUpCleanup =
      this.emittedPlaybackMs === 0 && Boolean(this.lastHardFlushBoundary?.flushed);
    const boundary = followUpCleanup ? undefined : this.flushBoundaryContext();
    if (!followUpCleanup) this.lastHardFlushBoundary = undefined;
    this.emittedPlaybackMs = 0;
    this.targetGain = 1.0;
    this.currentGain = 1.0;
    this.yieldedAtMs = 0;
    this.plane.setOverlapState('confirmed_interrupt');
    this.flushBinaryMediaPlane();
    drainOutputQueueBeforeClear(this.inner, env, false, boundary);
    this.inner.clearBuffer();
  }
  setOverlapTarget(mode: 'clear' | 'ducked' | 'yield'): void {
    this.targetGain = mode === 'ducked' ? DUCK_LINEAR_GAIN : mode === 'yield' ? 0.0 : 1.0;
  }
  setDeepDuck(): void {
    this.targetGain = FAST_BARGE_IN_THRESHOLDS.deepDuckGain;
  }
  immediateYieldFlush(env: Env = process.env): HardFlushBoundaryCommitResult | undefined {
    resetSpeculativeSonicTurn(this.sessionId);
    const boundary = this.flushBoundaryContext();
    this.lastHardFlushBoundary = undefined;
    this.emittedPlaybackMs = 0;
    this.targetGain = 0.0;
    this.currentGain = 0.0;
    this.yieldedAtMs = Date.now();
    this.plane.setOverlapState('confirmed_interrupt');
    this.flushBinaryMediaPlane();
    drainOutputQueueBeforeClear(this.inner, env, true, boundary);
    this.inner.clearBuffer();
    return this.lastHardFlushBoundary;
  }

  applyReflexBloom(presenceDb: number, warmthDb: number, durationMs: number): void {
    this.personaFilter?.triggerReflexBloom(presenceDb, warmthDb, durationMs);
  }

  async waitForPlayout(): Promise<voice.PlaybackFinishedEvent> {
    this.inner.waitForPlayout().catch(() => undefined);
    const innerPending = this.inner.pendingPlayoutSegments;
    if (typeof innerPending === 'number') {
      const drift = this.pendingPlayoutSegments - innerPending;
      for (let i = 0; i < drift; i++) {
        super.onPlaybackFinished({ playbackPosition: 0, interrupted: true });
      }
    }
    return super.waitForPlayout();
  }

  onPlaybackFinished(ev: voice.PlaybackFinishedEvent): void {
    this.emittedPlaybackMs = 0;
    this.lastHardFlushBoundary = undefined;
    this.targetGain = 1.0;
    this.currentGain = 1.0;
    this.yieldedAtMs = 0;
    super.onPlaybackFinished(ev);
  }
}

function nextAudioInChain(audio: voice.AudioOutput): voice.AudioOutput | undefined {
  const next: unknown = Reflect.get(audio, 'nextInChain');
  return next instanceof voice.AudioOutput ? next : undefined;
}

export function findDuplexMixerOutput(
  audio: voice.AudioOutput | null | undefined
): DuplexMixerOutput | null {
  for (let o: voice.AudioOutput | undefined = audio ?? undefined; o; o = nextAudioInChain(o)) {
    if (o instanceof DuplexMixerOutput) return o;
  }
  return null;
}

/** Mount `DuplexMixerOutput` in front of `session.output.audio` when `DUPLEX_AUDIO_MIXER=on`. */
export function ensureDuplexMixerOutput(
  session: LiveSessionLike,
  plane: HumanAudioPlane,
  personaFilter: PersonaAcousticFilter | null = null,
  sessionId?: string
): DuplexMixerOutput | null {
  if (!plane.flags.duplexAudioMixer || !plane.mixer) return null;
  const { output } = session;
  if (!output?.audio) return null;
  const existing = findDuplexMixerOutput(output.audio);
  if (existing) return existing;
  const wrapped = new DuplexMixerOutput(output.audio, plane, personaFilter, sessionId);
  output.audio = wrapped;
  return wrapped;
}

interface MicBargeInObservation {
  readonly frameDurationMs: number;
  readonly pGenuine: number;
  /** RMS level (dBFS) of echo-cleaned mic frame; silence (~-80 dBFS) must never trigger barge-in. */
  readonly rmsDb: number;
  /** Optional zero-crossing rate (`[0, 1]`) for sub-300 ms assertive high-ZCR floor-take discrimination. */
  readonly zcr?: number;
  /** True only when acoustic perception / VAD sees active caller voice (not silence). */
  readonly hasVoiceActivity: boolean;
  readonly wouldSuppress: boolean;
  readonly isSecondarySpeaker: boolean;
  readonly nowMs: number;
}

export interface MicBargeInActuator {
  readonly onMicFrame: (obs: MicBargeInObservation) => 'clear' | 'ducked' | 'interrupted';
  readonly reset: () => void;
}

function isPrimaryCallerSpeech(obs: MicBargeInObservation, plane: HumanAudioPlane): boolean {
  const tuning = plane.telemetry.getCurrentTuning();
  const turnedAway = plane.flags.airpodsHeadMotion && tuning.headGesture === 'turned_away';
  const voicedLevel =
    obs.rmsDb >= MIN_VOICE_RMS_DB ||
    (obs.rmsDb >= MIN_FRICATIVE_RMS_DB && (obs.zcr ?? 0) >= MIN_FRICATIVE_ZCR);
  return (
    obs.hasVoiceActivity &&
    voicedLevel &&
    !obs.wouldSuppress &&
    obs.pGenuine >= GENUINE_SPEECH_THRESHOLD &&
    !obs.isSecondarySpeaker &&
    !turnedAway
  );
}

function maybeTrackCallerProsody(sessionId: string | undefined, obs: MicBargeInObservation): void {
  if (sessionId && obs.hasVoiceActivity && !obs.isSecondarySpeaker) {
    updateSessionProsodyServo(sessionId, obs.rmsDb);
  }
}

/** 50 Hz acoustic duck-then-yield barge-in actuator with optional fast buffer flush. */
export function createMicBargeInActuator(
  session: LiveSessionLike,
  plane: HumanAudioPlane,
  sessionId?: string,
  env: Env = process.env
): MicBargeInActuator {
  let speechAccumMs = 0;
  let quietAccumMs = 0;
  let ducked = false;
  let lastInterruptAt = -Infinity;
  const tracker = createFastYieldAcousticTracker();

  const setDuck = (m: 'clear' | 'ducked' | 'yield'): void => {
    findDuplexMixerOutput(session.output?.audio)?.setOverlapTarget(m);
  };
  const reset = (): void => {
    [speechAccumMs, quietAccumMs] = [0, 0];
    tracker.reset();
    if (!ducked) return;
    ducked = false;
    plane.setOverlapState('clear');
    setDuck('clear');
  };

  return {
    reset,
    onMicFrame(obs: MicBargeInObservation): 'clear' | 'ducked' | 'interrupted' {
      if (!agentAudible(session)) {
        maybeTrackCallerProsody(sessionId, obs);
        reset();
        return 'clear';
      }
      if (!isPrimaryCallerSpeech(obs, plane)) {
        const expired = duplexFastYieldOn(env)
          ? tracker.observeQuiet(obs.frameDurationMs)
          : (quietAccumMs += obs.frameDurationMs) >= QUIET_RELEASE_MS;
        if (expired) reset();
        return ducked ? 'ducked' : 'clear';
      }
      quietAccumMs = 0;
      speechAccumMs += obs.frameDurationMs;
      if (!ducked && speechAccumMs >= DUCK_ONSET_MS) {
        ducked = true;
        plane.setOverlapState('uncertain_overlap');
        setDuck('ducked');
      }
      const mixer = findDuplexMixerOutput(session.output?.audio);
      maybeApplyDeepDuck(mixer, ducked, speechAccumMs, env);
      const tuning = plane.telemetry.getCurrentTuning();
      const fallbackConfirmMs = resolveBargeInConfirmMs(MIN_INTERRUPT_CONFIRM_MS, tuning, env);
      const v = evaluateAcousticYieldConfirm({ tracker, frameDurationMs: obs.frameDurationMs, speechAccumMs, fallbackConfirmMs, tuning, features: { rmsDb: obs.rmsDb, zcr: obs.zcr }, env }); // prettier-ignore
      if (
        !v.shouldYield ||
        obs.nowMs - lastInterruptAt < INTERRUPT_COOLDOWN_MS ||
        !currentReplyInterruptible(session)
      )
        return ducked ? 'ducked' : 'clear';
      [lastInterruptAt, speechAccumMs, ducked] = [obs.nowMs, 0, false];
      tracker.reset();
      plane.setOverlapState('confirmed_interrupt');
      setDuck('yield');
      const res = executeFastBargeInFlush(mixer, session, env);
      if (!res.interrupted) return 'clear';
      log.info({ sessionId, confirmMs: v.confirmMs, reason: v.reason, burstCount: v.burstCount, voicedMs: v.totalVoicedMs, flushed: res.flushed, route: tuning.route }, 'DUPLEX_ACOUSTIC_BARGE_IN_YIELD'); // prettier-ignore
      return 'interrupted';
    },
  };
}
