/**
 * Native Rust multi-track group mixer loader (`@ferni/perf` -> `NativeGroupMixer`).
 *
 * Replaces per-frame JS int16 summing + fixed-RMS `TalkerLedger` on 3-5 party `GROUP_CALL`
 * rooms with a single Rust pass featuring saturated `i16` mixing, adaptive per-track noise
 * floor + speech-band ZCR VAD, and fail-closed simultaneous-speech detection.
 *
 * Fails open cleanly to `null` when native bindings are unavailable (e.g. mocked tests),
 * letting `RoomMixInput` fall back to pure TypeScript `mixFrames` + `TalkerLedger`.
 *
 * @module agents/group-conversation/rust-group-mixer
 */

import { createRequire } from 'node:module';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'RustGroupMixer' });
const require = createRequire(import.meta.url);

interface NativeGroupMixOutputLike {
  readonly mixedPcm: Int16Array;
  readonly activeSpeakers: readonly string[];
  readonly ownerRms: number;
  readonly simultaneous: boolean;
}

export interface RustGroupMixerHandle {
  readonly mixFrame: (
    ownerPcm: Int16Array,
    guestIds: string[],
    guestPcms: Int16Array[],
    atMs: number
  ) => NativeGroupMixOutputLike;
  readonly dominantSpeaker: (fromMs: number, toMs: number) => string | null;
  readonly reset: () => void;
}

type NativeGroupMixerCtor = new (owner: string) => RustGroupMixerHandle;

let cachedCtor: NativeGroupMixerCtor | null | undefined;

function loadNativeGroupMixerCtor(): NativeGroupMixerCtor | null {
  if (cachedCtor !== undefined) return cachedCtor;
  if (flagOn('DISABLE_RUST_ACCELERATOR')) {
    cachedCtor = null;
    return null;
  }
  const candidates = [
    '@ferni/perf',
    '../../../apps/rust-perf/index.js',
    '../../../../apps/rust-perf/index.js',
  ];
  for (const id of candidates) {
    try {
      const mod = require(id) as { NativeGroupMixer?: NativeGroupMixerCtor };
      if (typeof mod.NativeGroupMixer === 'function') {
        cachedCtor = mod.NativeGroupMixer;
        return cachedCtor;
      }
    } catch {
      // Try next candidate path
    }
  }
  cachedCtor = null;
  return null;
}

/** Create a native Rust `NativeGroupMixer` for `owner`, or `null` if unavailable. */
export function createRustGroupMixer(owner: string): RustGroupMixerHandle | null {
  const Ctor = loadNativeGroupMixerCtor();
  if (!Ctor) return null;
  try {
    return new Ctor(owner);
  } catch (error: unknown) {
    log.warn({ error: String(error) }, 'Rust NativeGroupMixer unavailable; using TS mixer');
    return null;
  }
}
