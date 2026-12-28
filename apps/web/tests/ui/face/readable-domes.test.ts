/**
 * Readable caps (readableCaps switch, Seth's pick 2026-12-12): the 40 expressions
 * as 7 cap families that stay distinct at 64px, with no new features, the same
 * dimples and sparkle, and the same two-cubic form so every pose still blends.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRISIS_CALM_FACES } from '../../../src/config/crisis-faces.js';
import { MOTION_FLAG_KEYS } from '../../../src/config/motion-flags.js';
import {
  DOME_POSES,
  domePaths,
  type DomeCurve,
  type DomePose,
} from '../../../src/ui/face/dome-poses.js';
import {
  READABLE_CAPS,
  READABLE_DOME_POSES,
  activeDomePoses,
} from '../../../src/ui/face/readable-domes.js';

/** y of a cap edge at x (0..100), from its five pulls; top caps hang from y = 0, bottom caps rise from y = 100. */
function capY(curve: DomeCurve, x: number, edge: 0 | 100): number {
  const dir = edge === 0 ? 1 : -1;
  const [p1, p2, m, p3, p4] = curve.map((pull) => edge + dir * pull);
  const half = x <= 50 ? [edge, p1, p2, m] : [m, p3, p4, edge];
  const t = x <= 50 ? x / 50 : (x - 50) / 50;
  const u = 1 - t;
  return (
    u * u * u * half[0] + 3 * u * u * t * half[1] + 3 * u * t * t * half[2] + t * t * t * half[3]
  );
}

/** The visible silhouette: cap edges clipped to the head (a negative pull is outside it). */
function silhouette(pose: Pick<DomePose, 'top' | 'bottom'>): number[] {
  const xs = [20, 30, 40, 50, 60, 70, 80];
  return [
    ...xs.map((x) => Math.max(0, capY(pose.top, x, 0))),
    ...xs.map((x) => Math.min(100, capY(pose.bottom, x, 100))),
  ];
}

/** 3 viewBox units is about 2px on a 64px head: below that two faces read as the same. */
const READABLE_GAP = 3;
const differ = (a: number[], b: number[]): boolean =>
  a.some((v, i) => Math.abs(v - (b[i] ?? v)) >= READABLE_GAP);

/** How many faces a viewer can tell apart: greedy groups of poses within READABLE_GAP of a group's first. */
function distinctFaces(table: Readonly<Record<string, Pick<DomePose, 'top' | 'bottom'>>>): number {
  const reps: number[][] = [];
  for (const pose of Object.values(table)) {
    const s = silhouette(pose);
    if (reps.every((r) => differ(r, s))) reps.push(s);
  }
  return reps.length;
}

describe('readable cap families', () => {
  it('covers every expression and keeps its dimples and sparkle', () => {
    expect(Object.keys(READABLE_DOME_POSES).sort()).toEqual(Object.keys(DOME_POSES).sort());
    for (const [name, pose] of Object.entries(DOME_POSES)) {
      const readable = READABLE_DOME_POSES[name as keyof typeof DOME_POSES];
      expect(readable.dimpleOpacity, name).toBe(pose.dimpleOpacity);
      expect(readable.sparkle, name).toBe(pose.sparkle);
    }
  });

  it('uses all 7 families', () => {
    const families = new Set(Object.values(READABLE_CAPS).map((c) => c.family));
    expect([...families].sort()).toEqual([
      'droop',
      'heavy',
      'knit',
      'open',
      'smile',
      'soft',
      'tilt',
    ]);
  });

  it('any two poses from different families differ by about 2px at 64px', () => {
    const entries = Object.entries(READABLE_CAPS);
    for (const [a, ca] of entries) {
      for (const [b, cb] of entries) {
        if (ca.family === cb.family) continue;
        if (ca.family === 'open' || cb.family === 'open') continue; // checked below: open has no visible cap
        expect(differ(silhouette(ca), silhouette(cb)), `${a} vs ${b}`).toBe(true);
      }
    }
  });

  it('open faces show no cap at all, and every other face shows one', () => {
    for (const [name, c] of Object.entries(READABLE_CAPS)) {
      const s = silhouette(c);
      const capped = s.slice(0, 7).some((y) => y > 1) || s.slice(7).some((y) => y < 99);
      expect(capped, name).toBe(c.family !== 'open');
    }
  });

  it('reads as at least 14 different faces at 64px, against fewer today', () => {
    const today = distinctFaces(DOME_POSES);
    const readable = distinctFaces(READABLE_DOME_POSES);
    expect(readable).toBeGreaterThanOrEqual(14);
    expect(readable).toBeGreaterThan(today);
  });

  it('tilt is lower on one side, droop lifts at the centre, knit dips at the centre, smile lifts the cheeks', () => {
    const top = (name: keyof typeof READABLE_CAPS, x: number): number =>
      capY(READABLE_CAPS[name].top, x, 0);
    const bottom = (name: keyof typeof READABLE_CAPS, x: number): number =>
      capY(READABLE_CAPS[name].bottom, x, 100);
    expect(top('curious', 75) - top('curious', 25)).toBeGreaterThan(READABLE_GAP);
    expect(top('noticing', 25) - top('noticing', 75)).toBeGreaterThan(READABLE_GAP);
    expect(top('sad', 25) - top('sad', 50)).toBeGreaterThan(READABLE_GAP);
    expect(top('challenging', 50) - top('challenging', 25)).toBeGreaterThan(READABLE_GAP);
    expect(bottom('happy', 50) - bottom('happy', 25)).toBeGreaterThan(READABLE_GAP);
  });

  it('no cap reaches within 7/100 of the eyes (max depth 29), the same limit as today', () => {
    for (const [name, c] of Object.entries(READABLE_CAPS)) {
      for (let x = 0; x <= 100; x++) {
        expect(capY(c.top, x, 0), name).toBeLessThanOrEqual(29);
        expect(100 - capY(c.bottom, x, 100), name).toBeLessThanOrEqual(29);
      }
    }
  });

  it('every pose keeps the one two-cubic template, so it blends with today’s poses too', () => {
    const shapes = new Set(
      [...Object.values(READABLE_DOME_POSES), ...Object.values(DOME_POSES)].flatMap((pose) => {
        const p = domePaths(pose);
        return [p.top, p.bottom].map((d) => d.replace(/-?\d+(?:\.\d+)?/g, '#'));
      })
    );
    expect([...shapes]).toEqual(['M# #C# # # # # #C# # # # # #Z']);
  });
});

describe('readableCaps switch', () => {
  afterEach(() => localStorage.removeItem(MOTION_FLAG_KEYS.readableCaps));

  it('off by default: today’s domes', () => {
    expect(activeDomePoses()).toBe(DOME_POSES);
  });

  it('on: the readable families', () => {
    localStorage.setItem(MOTION_FLAG_KEYS.readableCaps, 'true');
    expect(activeDomePoses()).toBe(READABLE_DOME_POSES);
  });

  it('turns on from its own override key, ferni:readable-caps', () => {
    localStorage.setItem('ferni:readable-caps', 'on');
    expect(activeDomePoses()).toBe(READABLE_DOME_POSES);
  });

  it('turns on from its own build value, VITE_READABLE_CAPS', () => {
    vi.stubEnv('VITE_READABLE_CAPS', 'true');
    try {
      expect(activeDomePoses()).toBe(READABLE_DOME_POSES);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('the face draws from the readable families when on, and from today’s domes when off', async () => {
    document.body.innerHTML = '<div id="coach"><div id="coachAvatar"></div></div>';
    const { gsap } = await import('gsap');
    (window as unknown as { gsap: typeof gsap }).gsap = gsap;
    const face = await import('../../../src/ui/ferni-expressions.ui.js');
    face.initFerniExpressions();
    localStorage.setItem(MOTION_FLAG_KEYS.readableCaps, 'on');
    face.setExpression('curious', 0);
    expect(face.getLidBasePaths()).toEqual(domePaths(READABLE_DOME_POSES.curious));
    localStorage.removeItem(MOTION_FLAG_KEYS.readableCaps);
    face.setExpression('sad', 0);
    expect(face.getLidBasePaths()).toEqual(domePaths(DOME_POSES.sad));
  });
});

describe('readable caps under the crisis hold', () => {
  it('every face the crisis hold may show keeps today’s shape exactly', () => {
    for (const face of CRISIS_CALM_FACES) {
      expect(READABLE_DOME_POSES[face], face).toEqual(DOME_POSES[face]);
    }
  });

  it('the other faces do change shape', () => {
    const calm = new Set<string>(CRISIS_CALM_FACES);
    const changed = Object.keys(DOME_POSES).filter(
      (face) =>
        !calm.has(face) &&
        JSON.stringify(READABLE_DOME_POSES[face as keyof typeof DOME_POSES]) !==
          JSON.stringify(DOME_POSES[face as keyof typeof DOME_POSES])
    );
    expect(changed.length).toBeGreaterThanOrEqual(30);
  });
});
