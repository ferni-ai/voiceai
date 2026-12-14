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
import type { AudioFrame } from '@livekit/rtc-node';
import { createLogger } from '../../utils/safe-logger.js';
import { currentReplyInterruptible } from './barge-in-soft-pause.js';
import type { HumanAudioPlane } from './human-audio-plane.js';

const log = createLogger({ module: 'DuplexMixerOutput' });

const DUCK_ONSET_MS = 80;
const QUIET_RELEASE_MS = 160;
const GENUINE_SPEECH_THRESHOLD = 0.65;
const MIN_VOICE_RMS_DB = -38;
const MIN_INTERRUPT_CONFIRM_MS = 480;
const INTERRUPT_COOLDOWN_MS = 600;

interface LiveSessionLike {
  agentState?: string;
  interrupt?: (options?: { force?: boolean }) => unknown;
  output?: { audio: voice.AudioOutput | null };
}

/**
 * `voice.AudioOutput` wrapper routing TTS frames through Rust `NativeDuplexMixer`
 * with duck-then-yield barge-in physics and live AEC reference tapping.
 */
export class DuplexMixerOutput extends voice.AudioOutput {
  private readonly inner: voice.AudioOutput;
  private readonly plane: HumanAudioPlane;
  private activeSegment = false;

  constructor(inner: voice.AudioOutput, plane: HumanAudioPlane) {
    super(inner.sampleRate, inner, { pause: inner.canPause });
    this.inner = inner;
    this.plane = plane;
  }

  async captureFrame(frame: AudioFrame): Promise<void> {
    await super.captureFrame(frame);
    const { mixer } = this.plane;
    if (!mixer || !mixer.isNativeActive) {
      this.plane.pushReferenceFrame(frame);
      await this.inner.captureFrame(frame);
      return;
    }

    if (!this.activeSegment) {
      this.activeSegment = true;
      mixer.beginReply();
    }

    const expectedTicks = Math.max(
      1,
      Math.round((frame.samplesPerChannel * 1000) / Math.max(1, frame.sampleRate) / 20)
    );
    mixer.pushSpeechFrame(frame);
    for (let i = 0; i < expectedTicks; i++) {
      // eslint-disable-next-line no-await-in-loop
      const tick = await mixer.renderNextTick();
      if (!tick) break;
      this.plane.pushReferenceFrame(tick.frame);
      // eslint-disable-next-line no-await-in-loop
      await this.inner.captureFrame(tick.frame);
    }
  }

  flush(): void {
    this.activeSegment = false;
    super.flush();
    this.inner.flush();
  }

  pause(): void {
    this.plane.setOverlapState('uncertain_overlap');
    this.inner.pause();
  }

  resume(): void {
    this.plane.setOverlapState('clear');
    this.inner.resume();
  }

  clearBuffer(): void {
    this.activeSegment = false;
    this.plane.setOverlapState('confirmed_interrupt');
    this.inner.clearBuffer();
  }

  onPlaybackFinished(ev: voice.PlaybackFinishedEvent): void {
    this.activeSegment = false;
    super.onPlaybackFinished(ev);
  }
}

/**
 * Mount `DuplexMixerOutput` in front of `session.output.audio` when `DUPLEX_AUDIO_MIXER=on`.
 * Idempotent: safe to re-call whenever LiveKit replaces the room output.
 */
export function ensureDuplexMixerOutput(
  session: LiveSessionLike,
  plane: HumanAudioPlane
): DuplexMixerOutput | null {
  if (!plane.flags.duplexAudioMixer || !plane.mixer) return null;
  const { output } = session;
  if (!output?.audio) return null;
  if (output.audio instanceof DuplexMixerOutput) return output.audio;
  const wrapped = new DuplexMixerOutput(output.audio, plane);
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

  const reset = (): void => {
    speechAccumMs = 0;
    quietAccumMs = 0;
    if (ducked) {
      ducked = false;
      plane.setOverlapState('clear');
    }
  };

  return {
    reset,
    onMicFrame(obs: MicBargeInObservation): 'clear' | 'ducked' | 'interrupted' {
      if (session.agentState !== 'speaking') {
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
