/**
 * Worker-Startup Rust ONNX Session Pre-Warmup (`NativeSpeakerVerifier`, `NativeVapEngine`,
 * `NativeAcousticEot`).
 *
 * Each Rust binding caches its loaded `ort::session::Session` inside a process-wide `OnceLock`
 * keyed by model file path. Pre-loading those sessions once during worker boot eliminates the
 * ~1.0–1.1 s event-loop stall that otherwise fires at t ≈ 1.4 s on the first live call.
 *
 * Fails open cleanly when native bindings or model paths are absent.
 *
 * @module agents/gce/rust-onnx-warmup
 */
import { createRequire } from 'node:module';
import type { LogFn } from './warmup.js';

interface RustPerfWarmupExports {
  NativeSpeakerVerifier?: new (
    minEnrollMs?: number,
    secondaryThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
  NativeVapEngine?: new (
    speculativeThreshold?: number,
    backchannelThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
  NativeAcousticEot?: new (
    threshold?: number,
    sipThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
}

export interface RustOnnxWarmupSummary {
  readonly warmed: readonly string[];
  readonly durationMs: number;
}

const require = createRequire(import.meta.url);

/** Pre-warm configured Rust ONNX sessions into their process-wide `OnceLock` caches. */
export function prewarmRustOnnxModels(
  log?: LogFn,
  env: Record<string, string | undefined> = process.env,
  loader?: () => RustPerfWarmupExports | null
): RustOnnxWarmupSummary {
  const start = Date.now();
  const speakerPath = env.SPEAKER_MODEL_PATH?.trim() || undefined;
  const vapPath = env.VAP_MODEL_PATH?.trim() || undefined;
  const eotPath = env.ACOUSTIC_EOT_MODEL_PATH?.trim() || undefined;
  if (!speakerPath && !vapPath && !eotPath) {
    return { warmed: [], durationMs: 0 };
  }

  let mod: RustPerfWarmupExports | null = null;
  try {
    mod = loader ? loader() : (require('@ferni/perf') as RustPerfWarmupExports);
  } catch (error) {
    log?.('⚠️ Rust ONNX warmup skipped (@ferni/perf unavailable)', { error: String(error) });
    return { warmed: [], durationMs: Date.now() - start };
  }
  if (!mod) return { warmed: [], durationMs: Date.now() - start };

  const warmed: string[] = [];
  if (speakerPath && typeof mod.NativeSpeakerVerifier === 'function') {
    try {
      new mod.NativeSpeakerVerifier(2000, 0.62, speakerPath);
      warmed.push('speaker_verifier');
    } catch (error) {
      log?.('⚠️ Speaker ONNX pre-warm failed', { error: String(error) });
    }
  }
  if (vapPath && typeof mod.NativeVapEngine === 'function') {
    try {
      new mod.NativeVapEngine(0.6, 0.38, vapPath);
      warmed.push('vap_engine');
    } catch (error) {
      log?.('⚠️ VAP ONNX pre-warm failed', { error: String(error) });
    }
  }
  if (eotPath && typeof mod.NativeAcousticEot === 'function') {
    try {
      new mod.NativeAcousticEot(0.58, 0.65, eotPath);
      warmed.push('acoustic_eot');
    } catch (error) {
      log?.('⚠️ Acoustic EOT ONNX pre-warm failed', { error: String(error) });
    }
  }

  const durationMs = Date.now() - start;
  if (warmed.length > 0) {
    log?.('✅ Rust ONNX sessions pre-warmed (eliminates first-call load stall)', {
      warmed,
      durationMs,
    });
  }
  return { warmed, durationMs };
}
