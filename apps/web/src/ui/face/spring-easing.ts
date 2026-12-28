/**
 * A spring as a CSS easing, so the compositor plays it.
 *
 * Moving Ferni's face with JS on every frame restyles the page 60 times a
 * second, and moving anything inside an SVG lays it out 60 times a second.
 * Sampling the spring into a `linear()` easing and handing it to the Web
 * Animations API on HTML layers measured 0 layouts and 6 restyles a second
 * against 61/61 (voiceai-evidence/face-engine-2026-10-12/lid-bench). The feel
 * is the same spring the avatar already uses (avatar-motion/spring.ts).
 *
 * @module ui/face/spring-easing
 */

import { isAtRest, stepSpring, type SpringParams } from '../avatar-motion/spring.js';

export interface SpringEasing {
  /** A CSS `linear()` easing from 0 to 1 that traces the spring, overshoot included. */
  readonly easing: string;
  /** How long the spring takes to settle, in ms. */
  readonly durationMs: number;
}

const FRAME_SEC = 1 / 60;
const MAX_SEC = 3;
/** Points in the easing; enough to keep the overshoot's shape, few enough to stay small. */
const MAX_POINTS = 48;

const cache = new Map<string, SpringEasing>();

/** The spring from 0 to 1, one sample per 60 Hz frame, ending exactly on 1. */
function sampleSpring(p: SpringParams): { samples: number[]; seconds: number } {
  const samples: number[] = [0];
  let s = { x: 0, v: 0 };
  let t = 0;
  while (t < MAX_SEC) {
    s = stepSpring(s, 1, p, FRAME_SEC);
    t += FRAME_SEC;
    samples.push(s.x);
    if (isAtRest(s, 1, 1e-3)) break;
  }
  samples[samples.length - 1] = 1;
  return { samples, seconds: t };
}

export function springEasing(p: SpringParams): SpringEasing {
  const key = `${p.omega}:${p.zeta}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { samples, seconds } = sampleSpring(p);
  const last = samples.length - 1;
  const count = Math.min(last, MAX_POINTS - 1);
  const points =
    count <= 0
      ? samples
      : Array.from({ length: count + 1 }, (_, k) => samples[Math.round((k / count) * last)]!);
  const easing = `linear(${points.map((x) => Number(x.toFixed(4))).join(', ')})`;
  const made = { easing, durationMs: Math.round(seconds * 1000) };
  cache.set(key, made);
  return made;
}

/**
 * The same spring as an ease function (progress 0..1 to value), for GSAP
 * timelines, with the time it takes to settle. Play it over `durationMs`.
 */
export function springEaseFn(p: SpringParams): {
  ease: (progress: number) => number;
  durationMs: number;
} {
  const { samples, seconds } = sampleSpring(p);
  const last = samples.length - 1;
  const ease = (progress: number): number => {
    const at = Math.min(Math.max(progress, 0), 1) * last;
    const i = Math.floor(at);
    if (i >= last) return 1;
    const from = samples[i] ?? 1;
    return from + ((samples[i + 1] ?? 1) - from) * (at - i);
  };
  return { ease, durationMs: Math.round(seconds * 1000) };
}

/** The springs the face uses: a quick settle for eyes and lids, a softer one with overshoot for the body. */
export const FACE_SPRING: SpringParams = { omega: 22, zeta: 0.75 };
export const BODY_SPRING: SpringParams = { omega: 14, zeta: 0.55 };
