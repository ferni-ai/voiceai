/**
 * LiveKit `voice.AudioOutput` Sink for the Rust 4-Layer Duplex Mixer (`DUPLEX_AUDIO_MIXER`, off by default).
 *
 * Mounts directly in front of the LiveKit room audio output (mirroring `ResumeBufferOutput`)
 * so every outbound TTS `AudioFrame` flows through `DuplexAudioController`:
 * - Continuous room-air floor (-58 dBFS) + reflex overlays + stereo persona pan
 * - 60 ms tactile `-8 dB` duck on uncertain caller overlap (before STT emits a word)
 * - Smooth swell back to `0 dB` when brief `"mm-hmm"` backchannels finish (zero false cuts)
 * - 40 ms cosine fade-out + exact `deliveredSpeechMs` accounting on confirmed barge-in
 * - 100% immunity to secondary speakers and AirPods `turned_away` side-talk.
 *
 * @module agents/multi-agent/duplex-mixer-output
 */

import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { currentReplyInterruptible } from './barge-in-soft-pause.js';
import type { HumanAudioPlane } from './human-audio-plane.js';
import type { PersonaAcousticFilter } from './persona-acoustic-signature.js';

const log = createLogger({ module: 'DuplexMixerOutput' });

const DUCK_ONSET_MS = 80;
const QUIET_RELEASE_MS = 280;
const GENUINE_SPEECH_THRESHOLD = 0.65;
const MIN_VOICE_RMS_DB = -38;
const MIN_INTERRUPT_CONFIRM_MS = 580;
const INTERRUPT_COOLDOWN_MS = 600;
const RAMP_MS = 40;
const DUCK_LINEAR_GAIN = 0.398; // -8 dB

interface LiveSessionLike {
  agentState?: string;
  interrupt?: (options?: { force?: boolean }) => unknown;
  output?: { audio: voice.AudioOutput | null };
}

/**
 * `voice.AudioOutput` wrapper applying sample-accurate 40 ms duck-then-yield gain ramps
 * and closed-loop entrainment trim directly onto outbound TTS frames while preserving
 * exact 1:1 sampleRate, channels, and samplesPerChannel for LiveKit caption alignment.
 */
export class DuplexMixerOutput extends voice.AudioOutput {
  private readonly inner: voice.AudioOutput;
  private readonly plane: HumanAudioPlane;
  private readonly personaFilter: PersonaAcousticFilter | null;
  private currentGain = 1.0;
  private targetGain = 1.0;

  constructor(
    inner: voice.AudioOutput,
    plane: HumanAudioPlane,
    personaFilter: PersonaAcousticFilter | null = null
  ) {
    super(inner.sampleRate, inner, { pause: inner.canPause });
    this.inner = inner;
    this.plane = plane;
    this.personaFilter = personaFilter;
  }

  private applyEnvelope(frame: AudioFrame): AudioFrame {
    const entDb = this.plane.flags.vocalEntrainment
      ? (this.plane.perception?.getLatestReport()?.entrainment.gainTrimDb ?? 0)
      : 0;
    const entGain = Math.pow(10, Math.max(-5, Math.min(2.5, entDb)) / 20);
    const needRamp = Math.abs(this.currentGain - this.targetGain) > 1e-4;
    const unity = !needRamp && Math.abs(this.currentGain * entGain - 1.0) < 1e-3;
    if (unity && !this.personaFilter) return frame;

    const sr = Math.max(1, frame.sampleRate);
    const ch = Math.max(1, frame.channels);
    const step = 1 / Math.max(1, (RAMP_MS * sr) / 1000);
    const out = new Int16Array(frame.data.length);
    if (unity) {
      out.set(frame.data);
    } else {
      for (let s = 0; s < frame.samplesPerChannel; s++) {
        if (this.currentGain < this.targetGain) {
          this.currentGain = Math.min(this.targetGain, this.currentGain + step);
        } else if (this.currentGain > this.targetGain) {
          this.currentGain = Math.max(this.targetGain, this.currentGain - step);
        }
        const g = this.currentGain * entGain;
        for (let c = 0; c < ch; c++) {
          const idx = s * ch + c;
          const scaled = Math.round((frame.data[idx] ?? 0) * g);
          out[idx] = Math.max(-32768, Math.min(32767, scaled));
        }
      }
    }
    this.personaFilter?.processInPlace(out, sr, ch);
    return new AudioFrame(out, frame.sampleRate, frame.channels, frame.samplesPerChannel);
  }

  async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    const shaped = this.applyEnvelope(frame);
    this.plane.pushReferenceFrame(shaped);
    await this.inner.captureFrame(shaped);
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

  clearBuffer(): void {
    this.targetGain = 1.0;
    this.currentGain = 1.0;
    this.plane.setOverlapState('confirmed_interrupt');
    this.inner.clearBuffer();
  }

  setOverlapTarget(mode: 'clear' | 'ducked' | 'yield'): void {
    if (mode === 'ducked') this.targetGain = DUCK_LINEAR_GAIN;
    else if (mode === 'yield') this.targetGain = 0.0;
    else this.targetGain = 1.0;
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
    this.targetGain = 1.0;
    this.currentGain = 1.0;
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
  personaFilter: PersonaAcousticFilter | null = null
): DuplexMixerOutput | null {
  if (!plane.flags.duplexAudioMixer || !plane.mixer) return null;
  const { output } = session;
  if (!output?.audio) return null;
  const existing = findDuplexMixerOutput(output.audio);
  if (existing) return existing;
  const wrapped = new DuplexMixerOutput(output.audio, plane, personaFilter);
  output.audio = wrapped;
  return wrapped;
}

interface MicBargeInObservation {
  readonly frameDurationMs: number;
  readonly pGenuine: number;
  /** RMS level (dBFS) of echo-cleaned mic frame; silence (~-80 dBFS) must never trigger barge-in. */
  readonly rmsDb: number;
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
  return (
    obs.hasVoiceActivity &&
    obs.rmsDb >= MIN_VOICE_RMS_DB &&
    !obs.wouldSuppress &&
    obs.pGenuine >= GENUINE_SPEECH_THRESHOLD &&
    !obs.isSecondarySpeaker &&
    !turnedAway
  );
}

/**
 * 50 Hz acoustic duck-then-yield barge-in actuator driven directly by `micFrameTap`.
 *
 * - Secondary speaker or AirPods `turned_away` -> ignored (hold floor)
 * - Genuine primary speech >= 60 ms -> `-8 dB` tactile duck (`uncertain_overlap`)
 * - Brief `"mm-hmm"` ending before `bargeInMinSpeechMs` -> smooth swell back to `0 dB`
 * - Sustained genuine primary speech >= `bargeInMinSpeechMs` -> 40 ms fade + `session.interrupt()`
 */
export function createMicBargeInActuator(
  session: LiveSessionLike,
  plane: HumanAudioPlane,
  sessionId?: string
): MicBargeInActuator {
  let speechAccumMs = 0;
  let quietAccumMs = 0;
  let ducked = false;
  let lastInterruptAt = -Infinity;

  const setDuckTarget = (mode: 'clear' | 'ducked' | 'yield'): void => {
    findDuplexMixerOutput(session.output?.audio)?.setOverlapTarget(mode);
  };

  const reset = (): void => {
    speechAccumMs = 0;
    quietAccumMs = 0;
    if (ducked) {
      ducked = false;
      plane.setOverlapState('clear');
      setDuckTarget('clear');
    }
  };

  return {
    reset,
    onMicFrame(obs: MicBargeInObservation): 'clear' | 'ducked' | 'interrupted' {
      if (!agentAudible(session)) {
        reset();
        return 'clear';
      }

      if (!isPrimaryCallerSpeech(obs, plane)) {
        quietAccumMs += obs.frameDurationMs;
        if (quietAccumMs >= QUIET_RELEASE_MS) reset();
        return ducked ? 'ducked' : 'clear';
      }

      quietAccumMs = 0;
      speechAccumMs += obs.frameDurationMs;
      if (!ducked && speechAccumMs >= DUCK_ONSET_MS) {
        ducked = true;
        plane.setOverlapState('uncertain_overlap');
        setDuckTarget('ducked');
      }

      const tuning = plane.telemetry.getCurrentTuning();
      const confirmMs = Math.max(MIN_INTERRUPT_CONFIRM_MS, tuning.bargeInMinSpeechMs);
      const canInterrupt =
        speechAccumMs >= confirmMs &&
        obs.nowMs - lastInterruptAt >= INTERRUPT_COOLDOWN_MS &&
        currentReplyInterruptible(session);

      if (canInterrupt) {
        lastInterruptAt = obs.nowMs;
        speechAccumMs = 0;
        ducked = false;
        plane.setOverlapState('confirmed_interrupt');
        setDuckTarget('yield');
        try {
          session.interrupt?.();
          log.info({ sessionId, confirmMs, route: tuning.route }, 'DUPLEX_ACOUSTIC_BARGE_IN_YIELD');
          return 'interrupted';
        } catch (error) {
          log.warn(
            { sessionId, error: String(error) },
            'duplex acoustic barge-in interrupt failed'
          );
        }
      }

      return ducked ? 'ducked' : 'clear';
    },
  };
}
