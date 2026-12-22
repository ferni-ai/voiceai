/**
 * Session-scoped AirPods Head-Yaw -> Spatial Roundtable Binaural Focus Bridge.
 * Bounded packet parsing, EMA smoothing (`alpha = 0.35`), enter/exit cone hysteresis
 * (`enter <= 16 deg`, `exit > 20 deg`), zero module-level caller state, zero PII logging.
 * @module agents/multi-agent/spatial-yaw-bridge
 */

import type { Env } from '../../config/env-flag.js';
import {
  createSpatialRoundtableMixer,
  focusedPersonaForYaw,
  seatAzimuthForPersona,
  spatialRoundtableAudioOn,
} from './spatial-roundtable-audio.js';

const MAX_PACKET_BYTES = 1024;
const MAX_ROSTER_SIZE = 12;
const MAX_PERSONA_ID_LEN = 64;
const DEFAULT_ENTER_CONE_DEG = 16;
const DEFAULT_EXIT_CONE_DEG = 20;

interface SpatialYawState {
  readonly headYawDeg: number;
  readonly focusedPersonaId: string | null;
}

interface SpatialYawBridgeOptions {
  readonly activePersonas?: readonly string[];
  readonly sampleRate?: number;
  readonly minIntervalMs?: number;
  readonly emaAlpha?: number;
  readonly enterConeDeg?: number;
  readonly exitConeDeg?: number;
  readonly env?: Env;
  readonly nowMs?: () => number;
}

interface SpatialYawSessionBridge {
  readonly ingestPacket: (raw: Uint8Array | unknown, nowMs?: number) => SpatialYawState | null;
  readonly getState: () => SpatialYawState;
  readonly getFocusedPersona: (activePersonas?: readonly string[]) => string | null;
  readonly resolveSeatAudio: (mono: Int16Array, personaId: string) => Int16Array;
  readonly reset: () => void;
}

const clampYaw = (deg: number): number => Math.max(-90, Math.min(90, deg));

const ownProp = (rec: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(rec, key) ? rec[key] : undefined;

function sanitizeRoster(raw: unknown): readonly string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_ROSTER_SIZE) break;
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (
      trimmed.length > 0 &&
      trimmed.length <= MAX_PERSONA_ID_LEN &&
      trimmed !== '__proto__' &&
      !(trimmed in Object.prototype)
    ) {
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

function decodePacketRecord(
  raw: Uint8Array | unknown,
  decoder: TextDecoder
): Record<string, unknown> | null {
  let obj: unknown = raw;
  if (raw instanceof Uint8Array) {
    if (raw.byteLength === 0 || raw.byteLength > MAX_PACKET_BYTES) return null;
    try {
      obj = JSON.parse(decoder.decode(raw)) as unknown;
    } catch {
      return null;
    }
  }
  return obj !== null && typeof obj === 'object' && !Array.isArray(obj)
    ? (obj as Record<string, unknown>)
    : null;
}

function parseHeadYawPacket(
  raw: Uint8Array | unknown,
  decoder: TextDecoder
): { readonly yawDeg: number; readonly personas?: readonly string[] } | null {
  const rec = decodePacketRecord(raw, decoder);
  if (!rec) return null;
  const type = ownProp(rec, 'type');
  const rawYaw =
    type === 'head_yaw'
      ? ownProp(rec, 'yawDeg')
      : type === 'spatial_pose'
        ? ownProp(rec, 'headYawDeg')
        : undefined;
  if (typeof rawYaw !== 'number' || !Number.isFinite(rawYaw)) return null;
  const ts = ownProp(rec, 'ts');
  if (ts !== undefined && (typeof ts !== 'number' || !Number.isFinite(ts) || ts < 0)) return null;
  return { yawDeg: clampYaw(rawYaw), personas: sanitizeRoster(ownProp(rec, 'personas')) };
}

function resolveHysteresisFocus(
  headYawDeg: number,
  activePersonas: readonly string[],
  currentFocused: string | null,
  enterConeDeg: number,
  exitConeDeg: number
): string | null {
  if (activePersonas.length === 0) return null;
  let best: { id: string; dist: number } | null = null;
  for (const id of activePersonas) {
    const dist = Math.abs(seatAzimuthForPersona(id) - headYawDeg);
    if (!best || dist < best.dist) best = { id, dist };
  }
  if (!best) return null;

  if (currentFocused !== null && activePersonas.includes(currentFocused)) {
    const currentDist = Math.abs(seatAzimuthForPersona(currentFocused) - headYawDeg);
    if (currentDist <= exitConeDeg) {
      const margin = Math.max(0, exitConeDeg - enterConeDeg);
      const shouldSwitch =
        best.id !== currentFocused && best.dist <= enterConeDeg && best.dist + margin < currentDist;
      return shouldSwitch ? best.id : currentFocused;
    }
  }

  if (enterConeDeg === DEFAULT_ENTER_CONE_DEG) {
    return focusedPersonaForYaw(headYawDeg, activePersonas);
  }
  return best.dist <= enterConeDeg ? best.id : null;
}

/** Create a session-scoped head-yaw bridge gated behind `SPATIAL_ROUNDTABLE_AUDIO=on`. */
export function createSpatialYawSessionBridge(
  options: SpatialYawBridgeOptions = {}
): SpatialYawSessionBridge {
  const sampleRate = Math.max(8000, options.sampleRate ?? 24_000);
  const minIntervalMs = Math.max(0, options.minIntervalMs ?? 50);
  const alpha = Math.max(0.05, Math.min(1, options.emaAlpha ?? 0.35));
  const enterConeDeg = Math.max(1, options.enterConeDeg ?? DEFAULT_ENTER_CONE_DEG);
  const exitConeDeg = Math.max(enterConeDeg, options.exitConeDeg ?? DEFAULT_EXIT_CONE_DEG);
  const nowFn = options.nowMs ?? (() => Date.now());
  const decoder = new TextDecoder();

  let headYawDeg = 0;
  let focusedPersonaId: string | null = null;
  let lastAcceptedMs: number | null = null;
  let roster: readonly string[] = options.activePersonas ? [...options.activePersonas] : [];
  let mixer: ReturnType<typeof createSpatialRoundtableMixer> | null = null;
  const isEnabled = (): boolean => spatialRoundtableAudioOn(options.env);
  const updateFocus = (candidates: readonly string[]): string | null =>
    (focusedPersonaId = resolveHysteresisFocus(
      headYawDeg,
      candidates,
      focusedPersonaId,
      enterConeDeg,
      exitConeDeg
    ));

  return {
    ingestPacket(raw: Uint8Array | unknown, nowMs?: number): SpatialYawState | null {
      if (!isEnabled()) return null;
      const packet = parseHeadYawPacket(raw, decoder);
      if (!packet) return null;
      const sampleNow = nowMs ?? nowFn();
      if (lastAcceptedMs !== null && sampleNow - lastAcceptedMs < minIntervalMs) return null;
      lastAcceptedMs = sampleNow;
      headYawDeg = clampYaw(headYawDeg * (1 - alpha) + packet.yawDeg * alpha);
      if (packet.personas) roster = packet.personas;
      updateFocus(roster);
      return { headYawDeg, focusedPersonaId };
    },
    getState: () => ({ headYawDeg, focusedPersonaId }),
    getFocusedPersona: (activePersonas?: readonly string[]) =>
      isEnabled() ? updateFocus(activePersonas ?? roster) : null,
    resolveSeatAudio(mono: Int16Array, personaId: string): Int16Array {
      if (!isEnabled()) return mono;
      if (!mixer) mixer = createSpatialRoundtableMixer(sampleRate);
      return mixer.processMonoToStereo(mono, seatAzimuthForPersona(personaId), headYawDeg);
    },
    reset(): void {
      headYawDeg = 0;
      focusedPersonaId = null;
      lastAcceptedMs = null;
      mixer?.reset();
    },
  };
}
