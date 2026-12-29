/**
 * How each persona moves: its tempo and its bounce.
 *
 * Each persona bundle describes how its character moves, in
 * src/personas/bundles/<id>/content/behaviors/animation-personality.json:
 * `timing.base_multiplier` (below 1 is quicker) and
 * `motion_qualities.bounciness` (0 to 1). Until now nothing read them, so every
 * teammate moved like Ferni. The values are copied here because the web app
 * can't read the bundles at run time. tests/ui/avatar-motion/persona-motion.test.ts
 * fails when this table and the bundles disagree, so the bundles stay the
 * source. Anyone without a bundle file (Ferni, the Legends) moves at the base.
 *
 * Off unless the personaMotion switch (config/motion-flags.ts) is on. With it
 * off, everyone gets BASE_MOTION, which is how the avatar moves today.
 *
 * @module ui/avatar-motion/persona-motion
 */

import { isMotionFlagOn } from '../../config/motion-flags.js';
import { appState } from '../../state/app.state.js';
import type { SpeakerId } from '../../types/persona.js';
import type { SpringParams } from './spring.js';

export interface PersonaMotion {
  /** Multiplies how long a move takes: below 1 is quicker. */
  readonly tempo: number;
  /** 0 to 1: how much a move overshoots and how hard a nod or laugh kicks. 0.5 is the base. */
  readonly bounce: number;
}

export const BASE_MOTION: PersonaMotion = { tempo: 1, bounce: 0.5 };

/** From each bundle's animation-personality.json (checked by persona-motion.test.ts). */
export const PERSONA_MOTION: Readonly<Partial<Record<SpeakerId, PersonaMotion>>> = {
  'peter-john': { tempo: 0.8, bounce: 0.6 },
  'alex-chen': { tempo: 1.1, bounce: 0.5 },
  'maya-santos': { tempo: 0.95, bounce: 0.4 },
  'jordan-taylor': { tempo: 0.85, bounce: 0.8 },
  'nayan-patel': { tempo: 0.85, bounce: 0.4 },
};

/** Damping stays between these, so no persona rings on or goes sluggish. */
const MIN_ZETA = 0.2;
const MAX_ZETA = 1;

export function personaMotion(id: SpeakerId): PersonaMotion {
  return PERSONA_MOTION[id] ?? BASE_MOTION;
}

/** The motion of whoever is on screen now, or the base while the switch is off. */
export function activePersonaMotion(): PersonaMotion {
  if (!isMotionFlagOn('personaMotion')) return BASE_MOTION;
  return personaMotion(appState.get('activePersona').id);
}

/**
 * A spring tuned to a persona: a quicker tempo is a stiffer spring, and more
 * bounce is less damping. The base motion returns the spring unchanged.
 */
export function springForPersona(params: SpringParams, motion: PersonaMotion): SpringParams {
  const zeta = params.zeta * (1.5 - motion.bounce);
  return {
    omega: params.omega / motion.tempo,
    zeta: Math.min(MAX_ZETA, Math.max(MIN_ZETA, zeta)),
  };
}

/** A nod or laugh kick scaled by bounce: 0.5 leaves it as it is. */
export function kickForPersona(kick: number, motion: PersonaMotion): number {
  return kick * (0.5 + motion.bounce);
}
