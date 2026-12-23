/**
 * Mood acts: how Ferni's whole head acts out each mood, Luxo style (Seth,
 * 2026-12-22: direction A, "the head acts", caps only). The caps keep the
 * shape of the feeling; this table adds the posture and the tempo:
 * - a pose the head springs to and holds (lean, tilt, lift or sink, and a
 *   volume-keeping stretch);
 * - where the eyes look, which they do 140 ms before the head moves;
 * - a spring per mood, so joy is quick and bouncy and sadness slow and heavy;
 * - one gesture on arrival for a few moods (a hop, a pop, a sigh).
 *
 * Lengths are fractions of the avatar's size, so the same act reads the same
 * at every size; rotation is in degrees. Pure data and maths, no DOM.
 * Motion study: face-design-review-2026-12/motion/round2.html.
 *
 * @module ui/avatar-motion/mood-acts
 */

import type { SpringParams } from './spring.js';

export type MoodGesture = 'hop' | 'pop' | 'sigh';

export interface MoodAct {
  x: number;
  y: number;
  rotateDeg: number;
  /** Positive is taller and narrower, negative shorter and wider (squashScales). */
  stretch: number;
  gazeX: number;
  gazeY: number;
  spring: SpringParams;
  gesture?: MoodGesture;
}

const act = (
  pose: [x: number, y: number, rotateDeg: number, stretch: number],
  gaze: [x: number, y: number],
  spring: [omega: number, zeta: number],
  gesture?: MoodGesture
): MoodAct => ({
  x: pose[0],
  y: pose[1],
  rotateDeg: pose[2],
  stretch: pose[3],
  gazeX: gaze[0],
  gazeY: gaze[1],
  spring: { omega: spring[0], zeta: spring[1] },
  ...(gesture ? { gesture } : {}),
});

export const MOOD_ACTS = {
  neutral: act([0, 0, 0, 0], [0, 0], [13, 0.58]),
  attentive: act([0, 0.02, 0, -0.015], [0, 0.015], [13, 0.58]),
  curious: act([0.03, -0.03, 11, 0.035], [0.04, -0.025], [14.5, 0.41]),
  surprised: act([0, -0.06, 0, 0.05], [0, -0.01], [17.3, 0.32], 'pop'),
  thinking: act([-0.02, -0.01, -7, 0.01], [-0.04, -0.04], [8.4, 0.78]),
  warm: act([0, 0, 2, -0.005], [0, 0], [11, 0.59]),
  delighted: act([0, -0.01, 0, 0], [0, -0.01], [16, 0.28], 'hop'),
  proud: act([0, -0.04, -3, 0.02], [0, -0.02], [12.2, 0.49]),
  worried: act([-0.01, 0.02, -4, -0.01], [-0.025, 0.01], [11.8, 0.67]),
  empathetic: act([0.01, 0.035, 7, -0.015], [0.01, 0.02], [6, 0.95]),
  sad: act([0, 0.07, -3, -0.045], [0, 0.045], [5, 1], 'sigh'),
  sleepy: act([0, 0.06, 5, -0.04], [0, 0.03], [4, 1]),
} as const satisfies Record<string, MoodAct>;

export type MoodActName = keyof typeof MOOD_ACTS;

/** Expressions that act like one of the moods above. Anything else is neutral. */
const ACTS_LIKE: Readonly<Record<string, MoodActName>> = {
  happy: 'warm',
  pleased: 'warm',
  encouraging: 'warm',
  excited: 'delighted',
  celebrating: 'delighted',
  noticing: 'curious',
  curiousLean: 'curious',
  contemplative: 'thinking',
  skeptical: 'thinking',
  processing: 'thinking',
  present: 'attentive',
  waiting: 'attentive',
  listening: 'attentive',
  holdingSpace: 'empathetic',
  holding: 'empathetic',
  absorbing: 'empathetic',
  receiving: 'empathetic',
  accompanying: 'empathetic',
  concerned: 'worried',
  drowsy: 'sleepy',
  exhausted: 'sleepy',
  resting: 'sleepy',
};

/** The mood an expression acts as: itself, a mood it acts like, or neutral. */
export function moodNameFor(expression: string): MoodActName {
  if (Object.hasOwn(MOOD_ACTS, expression)) return expression as MoodActName;
  return Object.hasOwn(ACTS_LIKE, expression) ? (ACTS_LIKE[expression] ?? 'neutral') : 'neutral';
}

export function moodActFor(expression: string): MoodAct {
  return MOOD_ACTS[moodNameFor(expression)];
}

/** How much he acts: Seth picks one of the round 2 strengths. */
export const MOOD_ACTING_STRENGTHS = { gentle: 0.6, lively: 1, bold: 1.4 } as const;
export type MoodActingStrength = keyof typeof MOOD_ACTING_STRENGTHS;
export const DEFAULT_MOOD_ACTING_STRENGTH: MoodActingStrength = 'lively';
export const MOOD_ACTING_STRENGTH_KEY = 'ferni:mood-acting-strength';

export function strengthScale(name: string | null | undefined): number {
  return name && Object.hasOwn(MOOD_ACTING_STRENGTHS, name)
    ? MOOD_ACTING_STRENGTHS[name as MoodActingStrength]
    : MOOD_ACTING_STRENGTHS[DEFAULT_MOOD_ACTING_STRENGTH];
}

/** The eyes move this long before the head: he looks, then acts. */
export const EYES_LEAD_MS = 140;

/** A velocity kick, in units per second, `atMs` after the act starts. */
export interface Kick {
  atMs: number;
  part: 'y' | 'stretch';
  velocity: number;
}

/** Every act opens with a small squash against the coming move (anticipation). */
const ANTICIPATION: Kick = { atMs: 0, part: 'stretch', velocity: -0.45 };

const GESTURE_KICKS: Readonly<Record<MoodGesture, readonly Kick[]>> = {
  // Gathers, then hops and lands with a squash.
  hop: [
    { atMs: 150, part: 'y', velocity: -2.3 },
    { atMs: 150, part: 'stretch', velocity: 1.4 },
  ],
  // Dips, then springs up tall.
  pop: [
    { atMs: 0, part: 'y', velocity: 0.4 },
    { atMs: 120, part: 'y', velocity: -1.6 },
    { atMs: 120, part: 'stretch', velocity: 1.6 },
  ],
  // Breathes in once, then settles lower.
  sigh: [
    { atMs: 700, part: 'stretch', velocity: 0.9 },
    { atMs: 700, part: 'y', velocity: -0.2 },
  ],
};

/** The kicks for an act, scaled by strength. */
export function actKicks(a: MoodAct, scale: number): Kick[] {
  const kicks = [ANTICIPATION, ...(a.gesture ? GESTURE_KICKS[a.gesture] : [])];
  return kicks.map((k) => ({ ...k, velocity: k.velocity * scale }));
}
