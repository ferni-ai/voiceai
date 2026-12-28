/**
 * Binaural 3D Spatial Roundtable Audio & Head-Yaw Focus (`SPATIAL_ROUNDTABLE_AUDIO`).
 *
 * Seats each Ferni roundtable persona at a distinct physical angle around the listener
 * (Woodworth spherical-head ITD + equal-power ILD + contralateral head-shadow LPF) and
 * pairs with `AIRPODS_HEAD_MOTION` head yaw so turning your head toward a persona centers
 * their voice and tells Ferni who you're addressing.
 *
 * @module agents/multi-agent/spatial-roundtable-audio
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function spatialRoundtableAudioOn(env: Env = process.env): boolean {
  return flagOn('SPATIAL_ROUNDTABLE_AUDIO', env);
}

export function rustSpatialRoundtableDspOn(env: Env = process.env): boolean {
  return flagOn('RUST_SPATIAL_ROUNDTABLE_DSP', env);
}

interface RustSpatialClient {
  readonly renderSpatialStereo: (
    mono: Int16Array,
    azimuthDeg: number,
    headYawDeg?: number
  ) => Promise<Int16Array>;
}

/** Default physical seat angles around the virtual table (degrees; - left, + right). */
const PERSONA_SEAT_AZIMUTH_DEG: Readonly<Record<string, number>> = {
  ferni: 0,
  'peter-john': -26,
  'maya-habits': 26,
  'maya-santos': 26,
  'alex-chen': -42,
  'jordan-taylor': 42,
  'nayan-sharma': 14,
  'nayan-patel': 14,
};

const HEAD_RADIUS_M = 0.0875;
const SPEED_OF_SOUND_MS = 343.0;
const MAX_DELAY_SAMPLES = 64;
const FOCUS_CONE_DEG = 16;

export function seatAzimuthForPersona(personaId: string): number {
  return Object.hasOwn(PERSONA_SEAT_AZIMUTH_DEG, personaId)
    ? (PERSONA_SEAT_AZIMUTH_DEG[personaId] ?? 0)
    : 0;
}

/**
 * Determine which roundtable persona the listener is physically facing given AirPods
 * head yaw (`headYawDeg`, positive = turned right, negative = turned left).
 */
export function focusedPersonaForYaw(
  headYawDeg: number,
  activePersonas: readonly string[]
): string | null {
  if (activePersonas.length === 0) return null;
  let best: { id: string; dist: number } | null = null;
  for (const id of activePersonas) {
    const dist = Math.abs(seatAzimuthForPersona(id) - headYawDeg);
    if (!best || dist < best.dist) best = { id, dist };
  }
  return best && best.dist <= FOCUS_CONE_DEG ? best.id : null;
}

interface BinauralSpatializer {
  readonly processMonoToStereo: (
    mono: Int16Array,
    azimuthDeg: number,
    headYawDeg?: number
  ) => Int16Array;
  readonly reset: () => void;
}

function woodworthItdSeconds(azimuthDeg: number): number {
  const rad = (Math.max(-90, Math.min(90, azimuthDeg)) * Math.PI) / 180;
  return (HEAD_RADIUS_M / SPEED_OF_SOUND_MS) * (rad + Math.sin(rad));
}

/**
 * Create a stateful Woodworth ITD + ILD + contralateral head-shadow binaural spatializer.
 * Mirrors Rust `NativeBinauralSpatializer` sample-for-sample when native binding isn't present.
 */
export function createSpatialRoundtableMixer(sampleRate: number): BinauralSpatializer {
  const sr = Math.max(8000, sampleRate);
  const delayBuf = new Float32Array(MAX_DELAY_SAMPLES);
  let writePos = 0;
  let lpLeft = 0;
  let lpRight = 0;

  const readDelayed = (delaySamples: number): number => {
    const d = Math.max(0, Math.min(MAX_DELAY_SAMPLES - 2, delaySamples));
    const dFloor = Math.floor(d);
    const frac = d - dFloor;
    const idx0 = (writePos + MAX_DELAY_SAMPLES - dFloor) % MAX_DELAY_SAMPLES;
    const idx1 = (idx0 + MAX_DELAY_SAMPLES - 1) % MAX_DELAY_SAMPLES;
    const s0 = delayBuf[idx0] ?? 0;
    const s1 = delayBuf[idx1] ?? 0;
    return s0 + (s1 - s0) * frac;
  };

  return {
    reset(): void {
      delayBuf.fill(0);
      writePos = 0;
      lpLeft = 0;
      lpRight = 0;
    },

    processMonoToStereo(mono: Int16Array, azimuthDeg: number, headYawDeg = 0): Int16Array {
      const effectiveAz = Math.max(-90, Math.min(90, azimuthDeg - headYawDeg));
      const itdSamples = woodworthItdSeconds(effectiveAz) * sr;
      const delayL = itdSamples >= 0 ? itdSamples : 0;
      const delayR = itdSamples < 0 ? -itdSamples : 0;

      const pan = effectiveAz / 90;
      const angle = (pan + 1) * (Math.PI * 0.25);
      const gainL = Math.cos(angle);
      const gainR = Math.sin(angle);

      const shadow = Math.abs(pan);
      const alphaFar = Math.max(0.25, Math.min(1, 0.35 + (1 - shadow) * 0.65));
      const alphaL = pan > 0 ? alphaFar : 1;
      const alphaR = pan < 0 ? alphaFar : 1;

      const stereo = new Int16Array(mono.length * 2);
      for (let i = 0; i < mono.length; i++) {
        delayBuf[writePos] = (mono[i] ?? 0) / 32768;
        const rawL = readDelayed(delayL) * gainL;
        const rawR = readDelayed(delayR) * gainR;
        lpLeft += alphaL * (rawL - lpLeft);
        lpRight += alphaR * (rawR - lpRight);
        stereo[i * 2] = Math.max(-32768, Math.min(32767, Math.round(lpLeft * 32767)));
        stereo[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(lpRight * 32767)));
        writePos = (writePos + 1) % MAX_DELAY_SAMPLES;
      }
      return stereo;
    },
  };
}

/** The Rust render, or null when it throws or misses `budgetMs` (a late reply is ignored). */
async function rustRenderWithinBudget(
  client: RustSpatialClient,
  mono: Int16Array,
  azimuthDeg: number,
  headYawDeg: number,
  budgetMs: number | undefined
): Promise<Int16Array | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const render = client.renderSpatialStereo(mono, azimuthDeg, headYawDeg).catch(() => null);
    if (budgetMs === undefined) return await render;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), Math.max(0, budgetMs));
    });
    return await Promise.race([render, late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Spatialize one mono PCM frame via the Rust binary media plane (`OP_SPATIAL_RENDER`) when
 * `RUST_SPATIAL_ROUNDTABLE_DSP=on` and a sidecar client is attached. When Rust throws, returns
 * the wrong length or misses `budgetMs`, the local Woodworth mixer renders this same frame
 * instead. Either way exactly one engine renders the frame.
 */
export async function spatializeRoundtableFrame(input: {
  readonly mono: Int16Array;
  readonly azimuthDeg: number;
  readonly headYawDeg?: number;
  readonly rustClient?: RustSpatialClient | null;
  readonly fallback: BinauralSpatializer;
  readonly budgetMs?: number;
  readonly env?: Env;
}): Promise<{ readonly stereo: Int16Array; readonly engine: 'rust' | 'js' }> {
  const yaw = input.headYawDeg ?? 0;
  if (rustSpatialRoundtableDspOn(input.env) && input.rustClient) {
    const stereo = await rustRenderWithinBudget(
      input.rustClient,
      input.mono,
      input.azimuthDeg,
      yaw,
      input.budgetMs
    );
    if (stereo?.length === input.mono.length * 2) return { stereo, engine: 'rust' };
  }
  return {
    stereo: input.fallback.processMonoToStereo(input.mono, input.azimuthDeg, yaw),
    engine: 'js',
  };
}
