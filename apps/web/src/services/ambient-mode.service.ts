/**
 * Authenticated Ambient Mode Preferences & Procedural Soundscape Service.
 *
 * Bridges the web UI to `/api/ambient-mode/preferences` and synthesizes lush,
 * zero-byte procedural Web Audio ambient soundscapes (`rain`, `forest`,
 * `fireplace`) via the shared AudioContext — replacing silent placeholder loops.
 *
 * @module services/ambient-mode.service
 */

import { apiGet, apiPut } from '../utils/api.js';
import { getSharedAudioContext } from './shared-audio-context.js';

export type AmbientSoundscapeId = 'rain' | 'forest' | 'fireplace';

export interface AmbientModePreferences {
  readonly enabled: boolean;
  readonly quietHoursStart?: string;
  readonly quietHoursEnd?: string;
  readonly soundscape?: AmbientSoundscapeId | 'none';
  readonly proactiveNudges?: boolean;
}

export async function getAmbientModePreferences(): Promise<AmbientModePreferences | null> {
  const res = await apiGet<
    { preferences?: AmbientModePreferences } & Partial<AmbientModePreferences>
  >('/api/ambient-mode/preferences');
  if (!res.ok || !res.data) return null;
  if (res.data.preferences) return res.data.preferences;
  return {
    enabled: Boolean(res.data.enabled),
    quietHoursStart: res.data.quietHoursStart,
    quietHoursEnd: res.data.quietHoursEnd,
    soundscape: res.data.soundscape,
    proactiveNudges: res.data.proactiveNudges,
  };
}

export async function updateAmbientModePreferences(
  prefs: Partial<AmbientModePreferences>
): Promise<boolean> {
  const res = await apiPut('/api/ambient-mode/preferences', prefs);
  return res.ok;
}

const SOUNDSCAPE_FILTER: Readonly<
  Record<AmbientSoundscapeId, { type: BiquadFilterType; freq: number; q: number }>
> = {
  rain: { type: 'bandpass', freq: 950, q: 0.7 },
  forest: { type: 'lowpass', freq: 520, q: 0.9 },
  fireplace: { type: 'lowpass', freq: 260, q: 1.4 },
};

export interface AmbientSoundscapePlayer {
  readonly activeId: () => AmbientSoundscapeId | null;
  start: (id: AmbientSoundscapeId, volume?: number) => boolean;
  stop: () => void;
}

export function createAmbientSoundscapePlayer(): AmbientSoundscapePlayer {
  let currentId: AmbientSoundscapeId | null = null;
  let source: AudioBufferSourceNode | null = null;
  let gainNode: GainNode | null = null;

  const stop = (): void => {
    try {
      source?.stop();
      source?.disconnect();
      gainNode?.disconnect();
    } catch {
      // Already stopped or disconnected
    }
    source = null;
    gainNode = null;
    currentId = null;
  };

  const start = (id: AmbientSoundscapeId, volume = 0.14): boolean => {
    stop();
    const ctx = getSharedAudioContext();
    if (!ctx) return false;
    const sampleRate = ctx.sampleRate || 44_100;
    const length = sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Smooth brown/pink filtered noise loop
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 2.5;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    const cfg = SOUNDSCAPE_FILTER[id];
    filter.type = cfg.type;
    filter.frequency.value = cfg.freq;
    filter.Q.value = cfg.q;

    const gain = ctx.createGain();
    const targetGain = Math.min(0.4, Math.max(0.01, volume));
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(targetGain, ctx.currentTime + 0.6);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    source = src;
    gainNode = gain;
    currentId = id;
    return true;
  };

  return { activeId: () => currentId, start, stop };
}
