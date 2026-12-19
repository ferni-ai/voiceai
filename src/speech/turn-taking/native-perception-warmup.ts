/**
 * Worker-startup pre-warm for shared Rust ONNX perception sessions (`@ferni/perf`).
 *
 * `NativeSpeakerVerifier` (ECAPA-TDNN, ~84 MB), `NativeAcousticEot` (Smart-Turn v3.2, ~8.7 MB),
 * and `NativeVapEngine` cache compiled `ort::session::Session` instances in process-wide
 * `OnceLock` maps keyed by model path. Constructing them lazily on Call #1 synchronously
 * blocks the Node.js event loop for ~1.1 s on a cold worker; warming them during worker
 * startup (yielding between models) eliminates the cold-call startup stall completely.
 *
 * @module speech/turn-taking/native-perception-warmup
 */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import type { Env } from '../../config/env-flag.js';

const require = createRequire(import.meta.url);

interface NativePerceptionWarmupBindings {
  readonly NativeSpeakerVerifier?: new (
    minEnrollMs?: number,
    secondaryThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
  readonly NativeAcousticEot?: new (
    threshold?: number,
    sipThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
  readonly NativeVapEngine?: new (
    speculativeThreshold?: number,
    backchannelThreshold?: number,
    onnxModelPath?: string
  ) => unknown;
}

interface NativePerceptionWarmupResult {
  readonly speakerWarmed: boolean;
  readonly eotWarmed: boolean;
  readonly vapWarmed: boolean;
  readonly durationMs: number;
}

function existingModelPath(env: Env, key: string): string | undefined {
  const path = env[key]?.trim();
  return path && existsSync(path) ? path : undefined;
}

function loadPerfBindings(): NativePerceptionWarmupBindings | null {
  try {
    return require('@ferni/perf') as NativePerceptionWarmupBindings;
  } catch {
    return null;
  }
}

async function tryWarmModel(
  path: string | undefined,
  construct: ((modelPath: string) => unknown) | undefined
): Promise<boolean> {
  if (!path || !construct) return false;
  let ok = false;
  try {
    construct(path);
    ok = true;
  } catch {
    // Non-fatal: runtime falls back to DSP / prosodic heuristics if ONNX fails
  }
  await setImmediate();
  return ok;
}

/**
 * Pre-warm process-wide Rust ONNX session caches before the worker accepts live calls.
 * Only loads models whose env paths exist on disk; yields between models; never throws.
 */
export async function warmNativePerceptionModels(
  env: Env = process.env,
  bindings?: NativePerceptionWarmupBindings | null
): Promise<NativePerceptionWarmupResult> {
  const started = Date.now();
  const speakerPath = existingModelPath(env, 'SPEAKER_MODEL_PATH');
  const eotPath = existingModelPath(env, 'ACOUSTIC_EOT_MODEL_PATH');
  const vapPath = existingModelPath(env, 'VAP_MODEL_PATH');
  if (!speakerPath && !eotPath && !vapPath) {
    return { speakerWarmed: false, eotWarmed: false, vapWarmed: false, durationMs: 0 };
  }

  const mod = bindings !== undefined ? bindings : loadPerfBindings();
  if (!mod) {
    return { speakerWarmed: false, eotWarmed: false, vapWarmed: false, durationMs: 0 };
  }

  const SpeakerCtor = mod.NativeSpeakerVerifier;
  const EotCtor = mod.NativeAcousticEot;
  const VapCtor = mod.NativeVapEngine;

  const speakerWarmed = await tryWarmModel(
    speakerPath,
    typeof SpeakerCtor === 'function' ? (p) => new SpeakerCtor(2000, 0.62, p) : undefined
  );
  const eotWarmed = await tryWarmModel(
    eotPath,
    typeof EotCtor === 'function' ? (p) => new EotCtor(0.58, 0.65, p) : undefined
  );
  const vapWarmed = await tryWarmModel(
    vapPath,
    typeof VapCtor === 'function' ? (p) => new VapCtor(0.6, 0.38, p) : undefined
  );

  return { speakerWarmed, eotWarmed, vapWarmed, durationMs: Date.now() - started };
}
