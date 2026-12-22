/**
 * Rust Sub-Band NLMS AEC Bridge (`RUST_SUBBAND_AEC`, off by default).
 *
 * Upgrades `GateV0`'s JS broadband envelope gate to the frequency-domain Rust sub-band
 * NLMS echo canceller + coherence double-talk detector (`NativeSubbandAec` in `@ferni/audio`):
 * - Taps Ferni's outbound LiveKit `AudioSource` reference frames (room TTS + clips)
 * - Cleans inbound 16 kHz mic frames (returning echo-cancelled `AudioFrame` for VAD/STT)
 * - Exposes live `pGenuine`, `echoReturnLossDb`, `isDoubleTalk`, and `wouldSuppress`
 * - Accepts dynamic route aggression updates from `client-audio-telemetry.ts`
 *   (e.g., 1.35 on speakerphone/car Bluetooth, 0.60 on AirPods/headset).
 *
 * Fails open transparently when the flag is off or `@ferni/audio` lacks `NativeSubbandAec`.
 *
 * @module agents/multi-agent/self-voice-gate/rust-aec-bridge
 */

import { createRequire } from 'node:module';
import { AudioFrame } from '@livekit/rtc-node';
import { flagOn, type Env } from '../../../config/env-flag.js';
import { resamplePcmTo16k } from '../../../speech/turn-taking/index.js';
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'RustSubbandAecBridge' });
const require = createRequire(import.meta.url);

export function rustSubbandAecOn(env: Env = process.env): boolean {
  return flagOn('RUST_SUBBAND_AEC', env);
}

export interface AecProcessedMic {
  readonly frame: AudioFrame;
  readonly pGenuine: number;
  readonly echoReturnLossDb: number;
  readonly lagMs: number | null;
  readonly lockConf: number;
  readonly isDoubleTalk: boolean;
  readonly refActive: boolean;
  readonly wouldSuppress: boolean;
  readonly usingRustAec: boolean;
}

interface NativeSubbandAecLike {
  pushReference: (samples: Int16Array, sampleRate: number) => void;
  processMicFrame: (samples: Int16Array) => {
    cleanedPcm: Int16Array;
    pGenuine: number;
    echoReturnLossDb: number;
    lagMs?: number | null;
    lockConf: number;
    isDoubleTalk: boolean;
    refActive: boolean;
    wouldSuppress: boolean;
  };
  setAggression: (aggression: number) => void;
  reset: () => void;
}

type NativeSubbandAecCtor = new (aggression?: number) => NativeSubbandAecLike;

function loadNativeAecCtor(): NativeSubbandAecCtor | null {
  try {
    const mod = require('@ferni/audio') as { NativeSubbandAec?: NativeSubbandAecCtor };
    return typeof mod.NativeSubbandAec === 'function' ? mod.NativeSubbandAec : null;
  } catch (error) {
    log.debug({ error: String(error) }, 'NativeSubbandAec unavailable; failing open');
    return null;
  }
}

function toInt16View(data: ArrayBufferView): Int16Array {
  return new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2));
}

export class RustSubbandAecBridge {
  private readonly native: NativeSubbandAecLike | null;
  private failed = false;

  constructor(options: { aggression?: number; ctor?: NativeSubbandAecCtor | null } = {}) {
    const Ctor = options.ctor !== undefined ? options.ctor : loadNativeAecCtor();
    this.native = Ctor ? new Ctor(options.aggression) : null;
  }

  get isActive(): boolean {
    return this.native !== null && !this.failed;
  }

  pushReferenceFrame(frame: AudioFrame): void {
    if (!this.native || this.failed) return;
    try {
      const pcm = toInt16View(frame.data);
      const mono = frame.channels > 1 ? downsampleToMono(pcm, frame.channels) : pcm;
      this.native.pushReference(mono, frame.sampleRate);
    } catch (error) {
      this.failed = true;
      log.warn({ error: String(error) }, 'RustSubbandAec pushReference failed; failing open');
    }
  }

  setAggression(aggression: number): void {
    if (!this.native || this.failed) return;
    try {
      this.native.setAggression(aggression);
    } catch (error) {
      log.warn({ error: String(error) }, 'RustSubbandAec setAggression failed');
    }
  }

  processMicFrame(frame: AudioFrame): AecProcessedMic {
    if (!this.native || this.failed) {
      return {
        frame,
        pGenuine: 1,
        echoReturnLossDb: 0,
        lagMs: null,
        lockConf: 0,
        isDoubleTalk: false,
        refActive: false,
        wouldSuppress: false,
        usingRustAec: false,
      };
    }

    try {
      const pcm = toInt16View(frame.data);
      const mono = frame.channels > 1 ? downsampleToMono(pcm, frame.channels) : pcm;
      const pcm16k = resamplePcmTo16k(mono, frame.sampleRate);
      const res = this.native.processMicFrame(pcm16k);
      const outSr = pcm16k !== mono ? 16_000 : frame.sampleRate;
      const cleanedFrame = new AudioFrame(res.cleanedPcm, outSr, 1, res.cleanedPcm.length);
      return {
        frame: cleanedFrame,
        pGenuine: res.pGenuine,
        echoReturnLossDb: res.echoReturnLossDb,
        lagMs: res.lagMs ?? null,
        lockConf: res.lockConf,
        isDoubleTalk: res.isDoubleTalk,
        refActive: res.refActive,
        wouldSuppress: res.wouldSuppress,
        usingRustAec: true,
      };
    } catch (error) {
      this.failed = true;
      log.warn({ error: String(error) }, 'RustSubbandAec processMicFrame failed; failing open');
      return {
        frame,
        pGenuine: 1,
        echoReturnLossDb: 0,
        lagMs: null,
        lockConf: 0,
        isDoubleTalk: false,
        refActive: false,
        wouldSuppress: false,
        usingRustAec: false,
      };
    }
  }

  reset(): void {
    if (!this.native || this.failed) return;
    this.native.reset();
  }
}

function downsampleToMono(interleaved: Int16Array, channels: number): Int16Array {
  const frames = Math.floor(interleaved.length / channels);
  const out = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      sum += interleaved[i * channels + c] ?? 0;
    }
    out[i] = Math.round(sum / channels);
  }
  return out;
}
