/**
 * Per-persona micro-speech fingerprints (`TEAM_VOICES=on`, off by default).
 *
 * Without this, the micro-disfluency module (sonic-micro-disfluency.ts) gives every persona the same
 * filler cadence (`um`/`uh` at 2.8/100w) and `"I mean, "` repair phrasing.
 * Real people carry distinct speech habits:
 * - Alex Chen: clipped and precise — zero `"um"`/`"uh"` fillers, crisp `"or rather, "` repairs.
 * - Peter John: thinks out loud (`"uh"`/`"well"`, rapid `"wait, actually, "` self-repairs).
 * - Maya Santos: brisk, upbeat self-repairs and quick `"Haha,"` laugh.
 * - Jordan Taylor: kinetic momentum, pull-back `"wait, actually, "` repairs.
 * - Nayan Patel: unhurried, near-zero soft `"mm"` pauses and rare `"or rather, "` repairs.
 *
 * @module agents/multi-agent/persona-micro-speech-profiles
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export interface PersonaMicroSpeechProfile {
  readonly personaId: string;
  readonly fillers: readonly string[];
  readonly targetFilledPer100W: number;
  readonly filledCooldownTurns: number;
  readonly repairs: readonly string[];
  readonly repairCooldownTurns: number;
  readonly laughPrefix: string;
}

const LEGACY_LAUGH_PREFIX: Readonly<Record<string, string>> = {
  ferni: '[laughter] Heh, ',
  'maya-santos': '[laughter] Haha, ',
  'alex-chen': '[laughter] Heh, ',
  'jordan-taylor': '[laughter] Haha, ',
  'peter-john': '[laughter] Heh, ',
  'nayan-patel': '[laughter] Heh, ',
};

const DEFAULT_PROFILE: PersonaMicroSpeechProfile = {
  personaId: 'ferni',
  fillers: ['um', 'uh'],
  targetFilledPer100W: 2.8,
  filledCooldownTurns: 2,
  repairs: ['I mean, '],
  repairCooldownTurns: 2,
  laughPrefix: '[laughter] Heh, ',
};

export const PERSONA_MICRO_SPEECH_PROFILES: Readonly<Record<string, PersonaMicroSpeechProfile>> = {
  ferni: DEFAULT_PROFILE,
  'alex-chen': {
    personaId: 'alex-chen',
    fillers: [],
    targetFilledPer100W: 0,
    filledCooldownTurns: 99,
    repairs: ['or rather, ', 'actually, '],
    repairCooldownTurns: 3,
    laughPrefix: '[laughter] Heh, ',
  },
  'maya-santos': {
    personaId: 'maya-santos',
    fillers: ['uh', 'um'],
    targetFilledPer100W: 2.2,
    filledCooldownTurns: 2,
    repairs: ['wait, actually, ', 'I mean, '],
    repairCooldownTurns: 2,
    laughPrefix: '[laughter] Haha, ',
  },
  'peter-john': {
    personaId: 'peter-john',
    fillers: ['uh', 'well'],
    targetFilledPer100W: 3.0,
    filledCooldownTurns: 2,
    repairs: ['wait, actually, ', 'or rather, '],
    repairCooldownTurns: 2,
    laughPrefix: '[laughter] Heh, ',
  },
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    fillers: ['um', 'uh'],
    targetFilledPer100W: 2.4,
    filledCooldownTurns: 2,
    repairs: ['wait, actually, ', 'I mean, '],
    repairCooldownTurns: 2,
    laughPrefix: '[laughter] Haha, ',
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    fillers: ['mm'],
    targetFilledPer100W: 1.0,
    filledCooldownTurns: 4,
    repairs: ['or rather, '],
    repairCooldownTurns: 4,
    laughPrefix: '[laughter] Heh, ',
  },
  'john-bogle': {
    personaId: 'john-bogle',
    fillers: ['well'],
    targetFilledPer100W: 1.4,
    filledCooldownTurns: 3,
    repairs: ['or rather, '],
    repairCooldownTurns: 3,
    laughPrefix: '[laughter] Heh, ',
  },
  'joel-dickson': {
    personaId: 'joel-dickson',
    fillers: ['well', 'uh'],
    targetFilledPer100W: 1.8,
    filledCooldownTurns: 3,
    repairs: ['actually, ', 'I mean, '],
    repairCooldownTurns: 3,
    laughPrefix: '[laughter] Heh, ',
  },
};

/**
 * Resolve micro-speech fingerprint for `personaId`.
 * When `TEAM_VOICES` is off, preserves exact legacy filler/repair/laugh behavior.
 */
export function personaMicroSpeechProfile(
  personaId: string,
  env: Env = process.env
): PersonaMicroSpeechProfile {
  const key = personaId.trim().toLowerCase();
  if (!flagOn('TEAM_VOICES', env)) {
    const laughPrefix = LEGACY_LAUGH_PREFIX[key] ?? DEFAULT_PROFILE.laughPrefix;
    return laughPrefix === DEFAULT_PROFILE.laughPrefix
      ? DEFAULT_PROFILE
      : { ...DEFAULT_PROFILE, personaId: key, laughPrefix };
  }
  return PERSONA_MICRO_SPEECH_PROFILES[key] ?? DEFAULT_PROFILE;
}
