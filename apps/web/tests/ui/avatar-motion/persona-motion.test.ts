/**
 * Persona motion (behind ferni:persona-motion, off by default): each teammate's
 * spring body takes the tempo and bounce from its own bundle's
 * animation-personality.json, and the web table never drifts from the bundles.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { MOTION_FLAG_KEYS } from '../../../src/config/motion-flags.js';
import { PERSONAS } from '../../../src/config/personas.js';
import { appState } from '../../../src/state/app.state.js';
import {
  BASE_MOTION,
  PERSONA_MOTION,
  activePersonaMotion,
  kickForPersona,
  personaMotion,
  springForPersona,
  type PersonaMotion,
} from '../../../src/ui/avatar-motion/persona-motion.js';
import { createSpringBody } from '../../../src/ui/avatar-motion/spring-body.js';

const BUNDLES = resolve(__dirname, '../../../../../src/personas/bundles');

/** Every bundle that describes its motion: id -> its tempo and bounce. */
function bundleMotions(): Map<string, PersonaMotion> {
  const out = new Map<string, PersonaMotion>();
  for (const id of readdirSync(BUNDLES)) {
    const file = resolve(BUNDLES, id, 'content/behaviors/animation-personality.json');
    if (!existsSync(file)) continue;
    const json = JSON.parse(readFileSync(file, 'utf8')) as {
      timing: { base_multiplier: number };
      motion_qualities: { bounciness: number };
    };
    out.set(id, {
      tempo: json.timing.base_multiplier,
      bounce: json.motion_qualities.bounciness,
    });
  }
  return out;
}

afterEach(() => {
  localStorage.clear();
  appState.set('activePersona', PERSONAS.ferni);
});

describe('the persona motion table', () => {
  it('matches every bundle that describes its motion, both ways', () => {
    const bundles = bundleMotions();
    expect(bundles.size).toBeGreaterThanOrEqual(5);
    expect(Object.fromEntries(bundles)).toEqual(PERSONA_MOTION);
  });

  it('gives anyone without a bundle file the base motion', () => {
    expect(personaMotion('ferni')).toBe(BASE_MOTION);
  });
});

describe('the persona switch', () => {
  it('off: everyone moves at the base, even a teammate with a bundle', () => {
    appState.set('activePersona', PERSONAS['jordan-taylor']);
    expect(activePersonaMotion()).toBe(BASE_MOTION);
  });

  it('on: whoever is on screen moves their own way', () => {
    localStorage.setItem(MOTION_FLAG_KEYS.personaMotion, 'on');
    appState.set('activePersona', PERSONAS['jordan-taylor']);
    expect(activePersonaMotion()).toEqual({ tempo: 0.85, bounce: 0.8 });
    appState.set('activePersona', PERSONAS.ferni);
    expect(activePersonaMotion()).toBe(BASE_MOTION);
  });
});

describe('a spring tuned to a persona', () => {
  it('leaves the spring and kicks unchanged at the base motion', () => {
    expect(springForPersona({ omega: 22, zeta: 0.45 }, BASE_MOTION)).toEqual({
      omega: 22,
      zeta: 0.45,
    });
    expect(kickForPersona(-0.35, BASE_MOTION)).toBe(-0.35);
  });

  it('is stiffer for a quicker tempo and less damped for more bounce, within limits', () => {
    const quickBouncy = springForPersona({ omega: 20, zeta: 0.5 }, { tempo: 0.8, bounce: 0.8 });
    expect(quickBouncy.omega).toBeCloseTo(25);
    expect(quickBouncy.zeta).toBeCloseTo(0.35);
    expect(springForPersona({ omega: 8, zeta: 1 }, { tempo: 1, bounce: 0 }).zeta).toBe(1);
    expect(springForPersona({ omega: 30, zeta: 0.3 }, { tempo: 1, bounce: 1 }).zeta).toBe(0.2);
  });
});

/** The body's tallest stretch over a nod, and when it last moved, with this motion. */
function nodWith(motion?: PersonaMotion): { peak: number; settledAt: number } {
  const body = document.createElement('div');
  const transforms: string[] = [];
  const take = (frames: Keyframe[]) => {
    const t = frames.find((f) => typeof f.transform === 'string')?.transform;
    if (typeof t === 'string') transforms.push(t);
  };
  Object.defineProperty(body, 'animate', {
    value: (frames: Keyframe[]) => (take(frames), { effect: { setKeyframes: take }, cancel() {} }),
  });
  let now = 0;
  const frames: (() => void)[] = [];
  const spring = createSpringBody({
    body,
    eyes: null,
    reducedMotion: () => false,
    ...(motion ? { motion: () => motion } : {}),
    now: () => now,
    raf: (cb) => frames.push(cb),
    caf: () => {},
    schedule: (fn) => fn(),
  });
  spring.kick('nod');
  let peak = 0;
  let settledAt = 0;
  while (now < 3000 && frames.length) {
    now += 1000 / 60;
    frames.splice(0).forEach((cb) => cb());
    const sy = Number(/scale\([-\d.e]+, ([-\d.e]+)\)/.exec(transforms.at(-1) ?? '')?.[1] ?? 1);
    peak = Math.max(peak, Math.abs(sy - 1));
    if (Math.abs(sy - 1) > 1e-4) settledAt = now;
  }
  spring.dispose();
  return { peak, settledAt };
}

describe('the spring body with persona motion', () => {
  it("moves Ferni exactly as before when it's given the base motion", () => {
    // No motion given is how the body ran before this switch existed.
    expect(nodWith(BASE_MOTION)).toEqual(nodWith());
    expect(nodWith().peak).toBeGreaterThan(0.005);
  });

  it('settles sooner for a quicker tempo, at the same bounce', () => {
    const quick = nodWith({ tempo: 0.8, bounce: 0.5 });
    const slow = nodWith({ tempo: 1.1, bounce: 0.5 });
    expect(quick.settledAt).toBeLessThan(slow.settledAt);
  });

  it('nods bigger for more bounce, at the same tempo, and never past 5%', () => {
    const bouncy = nodWith({ tempo: 1, bounce: 0.8 });
    const grounded = nodWith({ tempo: 1, bounce: 0.4 });
    expect(bouncy.peak).toBeGreaterThan(grounded.peak);
    expect(bouncy.peak).toBeLessThanOrEqual(0.05 + 1e-9);
  });

  it('gives Jordan a bigger nod than Alex, as their bundles describe', () => {
    expect(nodWith(personaMotion('jordan-taylor')).peak).toBeGreaterThan(
      nodWith(personaMotion('alex-chen')).peak
    );
  });
});
