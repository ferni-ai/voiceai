/**
 * Procedural Brand Sound Synthesizer
 *
 * Synthesizes on-brand pentatonic Web Audio buffers for celebration and UI
 * sounds (no missing MP3 assets or network fetches) and centralizes user
 * audio / reduced-motion preference checks.
 *
 * @module services/brand-sound-synth
 */

import { isSoundOn } from './sound-director.js';

export type SynthSoundId =
  | 'celebration.small'
  | 'celebration.big'
  | 'celebration.milestone'
  | 'celebration.streak'
  | 'celebration.teamUnlock'
  | 'ui.buttonPress'
  | 'ui.toggleOn'
  | 'ui.toggleOff'
  | 'ui.messageSent';

interface SynthNote {
  readonly freq: number;
  readonly startSec: number;
  readonly durationSec: number;
  readonly gain: number;
}

interface SynthRecipe {
  readonly durationSec: number;
  readonly harmonics: readonly number[];
  readonly notes: readonly SynthNote[];
}

const SYNTH_RECIPES: Readonly<Record<SynthSoundId, SynthRecipe>> = {
  'celebration.small': {
    durationSec: 0.45,
    harmonics: [1, 0.25],
    notes: [
      { freq: 261.63, startSec: 0.0, durationSec: 0.18, gain: 0.22 },
      { freq: 392.0, startSec: 0.11, durationSec: 0.32, gain: 0.25 },
    ],
  },
  'celebration.big': {
    durationSec: 0.8,
    harmonics: [1, 0.3, 0.12],
    notes: [
      { freq: 261.63, startSec: 0.0, durationSec: 0.22, gain: 0.2 },
      { freq: 329.63, startSec: 0.11, durationSec: 0.24, gain: 0.22 },
      { freq: 392.0, startSec: 0.22, durationSec: 0.28, gain: 0.24 },
      { freq: 523.25, startSec: 0.34, durationSec: 0.44, gain: 0.28 },
    ],
  },
  'celebration.milestone': {
    durationSec: 1.0,
    harmonics: [1, 0.35, 0.15, 0.06],
    notes: [
      { freq: 196.0, startSec: 0.0, durationSec: 0.26, gain: 0.2 },
      { freq: 261.63, startSec: 0.1, durationSec: 0.28, gain: 0.22 },
      { freq: 329.63, startSec: 0.21, durationSec: 0.32, gain: 0.24 },
      { freq: 392.0, startSec: 0.33, durationSec: 0.38, gain: 0.26 },
      { freq: 523.25, startSec: 0.46, durationSec: 0.52, gain: 0.3 },
    ],
  },
  'celebration.streak': {
    durationSec: 0.55,
    harmonics: [1, 0.22],
    notes: [
      { freq: 293.66, startSec: 0.0, durationSec: 0.16, gain: 0.2 },
      { freq: 392.0, startSec: 0.1, durationSec: 0.18, gain: 0.22 },
      { freq: 440.0, startSec: 0.21, durationSec: 0.32, gain: 0.25 },
    ],
  },
  'celebration.teamUnlock': {
    durationSec: 0.9,
    harmonics: [1, 0.3, 0.14],
    notes: [
      { freq: 261.63, startSec: 0.0, durationSec: 0.24, gain: 0.2 },
      { freq: 293.66, startSec: 0.12, durationSec: 0.26, gain: 0.22 },
      { freq: 392.0, startSec: 0.24, durationSec: 0.32, gain: 0.25 },
      { freq: 659.25, startSec: 0.38, durationSec: 0.5, gain: 0.28 },
    ],
  },
  'ui.buttonPress': {
    durationSec: 0.06,
    harmonics: [1, 0.15],
    notes: [{ freq: 196.0, startSec: 0.0, durationSec: 0.055, gain: 0.16 }],
  },
  'ui.toggleOn': {
    durationSec: 0.12,
    harmonics: [1, 0.15],
    notes: [
      { freq: 329.63, startSec: 0.0, durationSec: 0.06, gain: 0.15 },
      { freq: 392.0, startSec: 0.045, durationSec: 0.075, gain: 0.18 },
    ],
  },
  'ui.toggleOff': {
    durationSec: 0.12,
    harmonics: [1, 0.15],
    notes: [
      { freq: 392.0, startSec: 0.0, durationSec: 0.06, gain: 0.16 },
      { freq: 329.63, startSec: 0.045, durationSec: 0.075, gain: 0.14 },
    ],
  },
  'ui.messageSent': {
    durationSec: 0.15,
    harmonics: [1, 0.2],
    notes: [
      { freq: 261.63, startSec: 0.0, durationSec: 0.07, gain: 0.15 },
      { freq: 329.63, startSec: 0.055, durationSec: 0.095, gain: 0.18 },
    ],
  },
};

/** True when the user prefers reduced motion via OS/browser settings. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** True when user audio preferences allow non-speech brand sounds. */
export function isBrandSoundAllowed(): boolean {
  return isSoundOn();
}

/** Render a pentatonic brand sound into an AudioBuffer on `ctx`. */
export function synthesizeBrandSound(
  ctx: AudioContext,
  soundId: SynthSoundId
): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const recipe = SYNTH_RECIPES[soundId];
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.ceil(recipe.durationSec * sampleRate));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const channel = buffer.getChannelData(0);

  for (const note of recipe.notes) {
    const startSample = Math.floor(note.startSec * sampleRate);
    const noteSamples = Math.max(1, Math.floor(note.durationSec * sampleRate));
    const attackSamples = Math.max(1, Math.floor(0.012 * sampleRate));
    const endSample = Math.min(length, startSample + noteSamples);

    for (let i = startSample; i < endSample; i++) {
      const local = i - startSample;
      const t = local / sampleRate;
      const attack = local < attackSamples ? local / attackSamples : 1;
      const decay = Math.exp((-4.5 * local) / noteSamples);
      const env = attack * decay * note.gain;

      let sample = 0;
      for (let h = 0; h < recipe.harmonics.length; h++) {
        sample += Math.sin(2 * Math.PI * note.freq * (h + 1) * t) * recipe.harmonics[h]!;
      }
      channel[i] = Math.max(-1, Math.min(1, channel[i]! + sample * env));
    }
  }

  return buffer;
}
