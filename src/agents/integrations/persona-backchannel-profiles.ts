/**
 * Per-persona backchannel cadence and clip pools (`TEAM_VOICES=on`, off by default).
 *
 * Without this, every teammate listens with Ferni's exact cadence (5s / 0.6)
 * and generic pool ("Mm-hmm", "Mhm", "Yeah", "Right", "Mm"), leaving the
 * persona-specific clips already rendered at boot in `reaction-clips.ts`
 * ("Got it", "Interesting", "Uh-huh", "Yes", "Indeed", "Ah") unplayed.
 *
 * Every token here is strictly a subset of `backchannelsFor(personaId)` in
 * `reaction-clips.ts` (pinned by `persona-backchannel-profiles.test.ts`).
 *
 * @module agents/integrations/persona-backchannel-profiles
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export interface BackchannelPolicyShape {
  readonly minTurns: number;
  readonly minSpeakingMs: number;
  readonly minIntervalMs: number;
  readonly agentGraceMs: number;
  readonly probability: number;
  readonly emotionalProbability: number;
  readonly heavyMinIntervalMs: number;
}

export interface PersonaBackchannelProfile {
  readonly personaId: string;
  readonly policy: BackchannelPolicyShape;
  readonly neutral: readonly string[];
  readonly soft: readonly string[];
}

export const DEFAULT_BACKCHANNEL_POLICY: BackchannelPolicyShape = {
  minTurns: 1,
  minSpeakingMs: 2500,
  minIntervalMs: 5000,
  agentGraceMs: 1500,
  probability: 0.6,
  emotionalProbability: 0.4,
  heavyMinIntervalMs: 7000,
};

export const DEFAULT_NEUTRAL_POOL: readonly string[] = ['Mm-hmm', 'Mhm', 'Yeah', 'Right', 'Mm'];
export const DEFAULT_SOFT_POOL: readonly string[] = ['Mm', 'Mhm', 'Mm-hmm'];

const DEFAULT_PROFILE: PersonaBackchannelProfile = {
  personaId: 'ferni',
  policy: DEFAULT_BACKCHANNEL_POLICY,
  neutral: DEFAULT_NEUTRAL_POOL,
  soft: DEFAULT_SOFT_POOL,
};

export const PERSONA_BACKCHANNEL_PROFILES: Readonly<Record<string, PersonaBackchannelProfile>> = {
  ferni: DEFAULT_PROFILE,
  'alex-chen': {
    personaId: 'alex-chen',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 6500,
      probability: 0.48,
      emotionalProbability: 0.32,
      heavyMinIntervalMs: 8500,
    },
    neutral: ['Got it', 'Right', 'I see', 'Okay', 'Mm'],
    soft: ['Mm', 'I see', 'Mhm'],
  },
  'maya-santos': {
    personaId: 'maya-santos',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 4500,
      probability: 0.65,
      emotionalProbability: 0.45,
      heavyMinIntervalMs: 7000,
    },
    neutral: ['Mhm', 'Yeah', 'Okay', 'Mm-hmm', 'Right'],
    soft: ['Mm', 'Mhm', 'I hear you'],
  },
  'peter-john': {
    personaId: 'peter-john',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 5000,
      probability: 0.58,
      emotionalProbability: 0.36,
      heavyMinIntervalMs: 7500,
    },
    neutral: ['Interesting', 'Right', 'Okay', 'Mm', 'Yeah'],
    soft: ['Mm', 'Hmm', 'Mhm'],
  },
  'jordan-taylor': {
    personaId: 'jordan-taylor',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 4200,
      probability: 0.68,
      emotionalProbability: 0.44,
      heavyMinIntervalMs: 7000,
    },
    neutral: ['Uh-huh', 'Yeah', 'Oh!', 'Mm-hmm', 'Yes!'],
    soft: ['Mm', 'Mhm', 'Mm-hmm'],
  },
  'nayan-patel': {
    personaId: 'nayan-patel',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 9000,
      probability: 0.35,
      emotionalProbability: 0.25,
      heavyMinIntervalMs: 11000,
    },
    neutral: ['Mm', 'Yes', 'I see', 'Ah', 'Indeed'],
    soft: ['Mm', 'Ah', 'I see'],
  },
  'john-bogle': {
    personaId: 'john-bogle',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 8000,
      probability: 0.4,
      emotionalProbability: 0.28,
      heavyMinIntervalMs: 10000,
    },
    neutral: ['Mm', 'Right', 'Mm-hmm', 'Yeah'],
    soft: ['Mm', 'Mhm', 'Mm-hmm'],
  },
  'joel-dickson': {
    personaId: 'joel-dickson',
    policy: {
      ...DEFAULT_BACKCHANNEL_POLICY,
      minIntervalMs: 5500,
      probability: 0.55,
      emotionalProbability: 0.35,
      heavyMinIntervalMs: 7500,
    },
    neutral: ['Right', 'Mhm', 'Yeah', 'Mm-hmm'],
    soft: ['Mm', 'Mhm', 'Mm-hmm'],
  },
};

/**
 * Resolve a persona's backchannel cadence and clip pools.
 * Returns Ferni's default profile whenever `heavy` (crisis/grave call) is true,
 * `TEAM_VOICES` is off, or persona is unknown so crisis-risk calls stay unchanged.
 */
export function personaBackchannelProfile(
  personaId?: string,
  env: Env = process.env,
  heavy = false
): PersonaBackchannelProfile {
  if (heavy || !personaId || !flagOn('TEAM_VOICES', env)) return DEFAULT_PROFILE;
  const key = personaId.trim().toLowerCase();
  return PERSONA_BACKCHANNEL_PROFILES[key] ?? DEFAULT_PROFILE;
}
