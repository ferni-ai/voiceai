/**
 * Pure PCM conversion, fallback DSP, frame boundary shaping, and whisper proximity EQ helpers.
 *
 * @module agents/shared/performance/post-tts-dsp
 */

import { AudioFrame } from '@livekit/rtc-node';
import {
  TransformStream as NodeTransformStream,
  type ReadableStream as NodeReadableStream,
} from 'node:stream/web';

import { timingUserdata } from '../frame-timings.js';
import type { RustAudioModule } from './post-tts-native-types.js';
import {
  WhisperProximityEq,
  shouldApplyWhisperProximityEq,
  type WhisperProximityOptions,
} from './whisper-proximity-eq.js';

/** Convert Int16 PCM samples to Float32 (-1.0 to 1.0 range). */
export function int16ToFloat32(int16Samples: Int16Array): Float32Array {
  const float32Samples = new Float32Array(int16Samples.length);
  for (let i = 0; i < int16Samples.length; i++) {
    float32Samples[i] = int16Samples[i] / 32768;
  }
  return float32Samples;
}

/** Convert Float32 samples back to Int16 PCM with TPDF dithering. */
export function float32ToInt16(float32Samples: Float32Array): Int16Array {
  const int16Samples = new Int16Array(float32Samples.length);
  for (let i = 0; i < float32Samples.length; i++) {
    const clipped = Math.max(-1, Math.min(1, float32Samples[i]));
    const scaled = clipped * 32767;
    const dither = Math.random() - 0.5 + (Math.random() - 0.5);
    int16Samples[i] = Math.round(scaled + dither);
  }
  return int16Samples;
}

/** JavaScript fallback for soft attack (raised cosine fade-in). */
export function jsApplySoftAttack(
  samples: Float32Array,
  attackMs: number,
  sampleRate: number
): void {
  const attackSamples = Math.floor((attackMs / 1000) * sampleRate);
  for (let i = 0; i < attackSamples && i < samples.length; i++) {
    const envelope = 0.5 * (1 - Math.cos(Math.PI * (i / attackSamples)));
    samples[i] *= envelope;
  }
}

/** JavaScript fallback for soft release (raised cosine fade-out). */
export function jsApplySoftRelease(
  samples: Float32Array,
  releaseMs: number,
  sampleRate: number
): void {
  const releaseSamples = Math.floor((releaseMs / 1000) * sampleRate);
  const startIdx = Math.max(0, samples.length - releaseSamples);
  for (let i = startIdx; i < samples.length; i++) {
    const position = i - startIdx;
    const envelope = 0.5 * (1 + Math.cos(Math.PI * (position / releaseSamples)));
    samples[i] *= envelope;
  }
}

/** Simple JavaScript RMS compression fallback. */
export function jsApplySimpleCompression(
  samples: Float32Array,
  thresholdDb: number,
  ratio: number
): void {
  const thresholdLinear = Math.pow(10, thresholdDb / 20);
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > thresholdLinear) {
      const over = abs - thresholdLinear;
      const compressed = thresholdLinear + over / ratio;
      samples[i] = samples[i] > 0 ? compressed : -compressed;
    }
  }
}

/** Apply soft attack (fade-in) to a single AudioFrame. */
export function applySoftAttackToFrame(
  frame: AudioFrame,
  attackMs: number,
  sampleRate: number,
  rust: RustAudioModule | null
): AudioFrame {
  const frameData = frame.data;
  const int16Samples = new Int16Array(
    frameData.buffer,
    frameData.byteOffset,
    frameData.byteLength / 2
  );
  let float32Samples = int16ToFloat32(int16Samples);
  if (rust) {
    float32Samples = rust.applySoftAttack(float32Samples, attackMs, sampleRate);
  } else {
    jsApplySoftAttack(float32Samples, attackMs, sampleRate);
  }
  const enhancedInt16 = float32ToInt16(float32Samples);
  return new AudioFrame(enhancedInt16, sampleRate, 1, enhancedInt16.length);
}

/** Apply soft release (fade-out) to a single AudioFrame. */
export function applySoftReleaseToFrame(
  frame: AudioFrame,
  releaseMs: number,
  sampleRate: number,
  rust: RustAudioModule | null
): AudioFrame {
  const frameData = frame.data;
  const int16Samples = new Int16Array(
    frameData.buffer,
    frameData.byteOffset,
    frameData.byteLength / 2
  );
  let float32Samples = int16ToFloat32(int16Samples);
  if (rust) {
    float32Samples = rust.applySoftRelease(float32Samples, releaseMs, sampleRate);
  } else {
    jsApplySoftRelease(float32Samples, releaseMs, sampleRate);
  }
  const enhancedInt16 = float32ToInt16(float32Samples);
  return new AudioFrame(enhancedInt16, sampleRate, 1, enhancedInt16.length);
}

/** Pipe stream through optional whisper proximity EQ when EXPRESSIVE_REGISTERS is enabled. */
export function applyWhisperProximityEq(
  stream: NodeReadableStream<AudioFrame>,
  config: WhisperProximityOptions
): NodeReadableStream<AudioFrame> {
  if (!shouldApplyWhisperProximityEq(config)) return stream;
  let eq: WhisperProximityEq | null = null;
  return stream.pipeThrough(
    new NodeTransformStream<AudioFrame, AudioFrame>({
      transform(frame, controller) {
        if (frame.channels !== 1) return controller.enqueue(frame);
        if (!eq || eq.sampleRate !== frame.sampleRate)
          eq = new WhisperProximityEq(frame.sampleRate);
        const n = frame.samplesPerChannel;
        const pcm = new Int16Array(frame.data.buffer, frame.data.byteOffset, n);
        const out = eq.processPcm16(pcm);
        controller.enqueue(new AudioFrame(out, frame.sampleRate, 1, n, timingUserdata(frame)));
      },
    })
  );
}
