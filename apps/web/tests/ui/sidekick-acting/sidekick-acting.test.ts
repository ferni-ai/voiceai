/**
 * Sidekick acting (sidekickActing switch): Ferni's eyes go first, then the prop
 * appears against his head and draws itself on; props are rare; a word only
 * where the shape could be misread. Off: today's floating icons, unchanged.
 *
 * Drives the real sidekicks module through its real listeners, with real GSAP.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/utils/gsap-setup.js', async () => {
  const { gsap } = await import('gsap');
  return { gsap, default: gsap };
});

import { gsap } from 'gsap';

import { dispose, initAvatarSidekicks, showSidekick } from '../../../src/ui/avatar-sidekicks.ui.js';
import { AVATAR_GLANCE_EVENT } from '../../../src/ui/avatar-motion/gaze.js';
import {
  PROP_GAP_MS,
  SAME_PROP_GAP_MS,
  propAllowed,
} from '../../../src/ui/sidekick-acting/props.js';

const props = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>('.sidekick-prop'));
const oldIcons = (): Element[] => Array.from(document.querySelectorAll('.sidekick-icon'));
const cue = (type: string, detail?: unknown): void => {
  document.dispatchEvent(new CustomEvent(type, { detail }));
};
let glances: CustomEvent[] = [];
const onGlance = (e: Event): void => {
  glances.push(e as CustomEvent);
};
let reduced = false;
/** GSAP's clock, driven by hand alongside the fake timers. */
let clock = 0;
function advance(ms: number): void {
  for (let left = ms; left > 0; left -= 16) {
    const step = Math.min(16, left);
    vi.advanceTimersByTime(step);
    clock += step / 1000;
    gsap.updateRoot(clock);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  gsap.ticker.remove(gsap.updateRoot);
  clock = gsap.ticker.time + 1;
  gsap.updateRoot(clock);
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
  reduced = false;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce') }));
  localStorage.setItem('ferni:sidekick-acting', 'on');
  document.body.innerHTML = '<div id="coach"><div class="avatar-container"></div></div>';
  glances = [];
  window.addEventListener(AVATAR_GLANCE_EVENT, onGlance);
  initAvatarSidekicks();
});

afterEach(() => {
  window.removeEventListener(AVATAR_GLANCE_EVENT, onGlance);
  dispose();
  localStorage.clear();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
  gsap.ticker.add(gsap.updateRoot);
});

describe('acting a sidekick out', () => {
  it('the eyes glance toward the prop first, then the prop draws on against his head', () => {
    cue('ferni:music-state', { state: 'playing', isAmbient: true });
    expect(glances).toHaveLength(1);
    expect(glances[0].detail.x).toBeGreaterThan(0); // right slot: glance right
    const [prop] = props();
    expect(prop.classList.contains('sidekick-prop--right')).toBe(true);
    expect(oldIcons()).toHaveLength(0);
    const shapes = Array.from(prop.querySelectorAll('svg > *'));
    expect(shapes.length).toBeGreaterThan(0);
    advance(16);
    expect(Number(prop.style.opacity)).toBe(0); // still waiting on the eyes
    expect(shapes[0].getAttribute('stroke-dashoffset')).toBe('1'); // undrawn
    advance(1200);
    expect(Number(prop.style.opacity)).toBe(1);
    expect(Number(shapes[0].getAttribute('stroke-dashoffset'))).toBeCloseTo(0, 2); // drawn on
  });

  it('memory shows a bookmark with the word, and leaves when its time is up', () => {
    cue('ferni:memory-callback');
    const [prop] = props();
    expect(prop.querySelector('svg path')?.getAttribute('d')).toMatch(/^m19 21-7-4-7 4V5/);
    expect(prop.querySelector('.sidekick-prop__word')?.textContent).toBe('Remembering');
    advance(5000);
    expect(props()).toHaveLength(0);
  });

  it('music gets no word: a note cannot be misread', () => {
    cue('ferni:music-state', { state: 'playing', isAmbient: false });
    expect(props()[0].querySelector('.sidekick-prop__word')).toBeNull();
  });

  it('is rare: a second ambient prop inside the gap is dropped, a game the person started is not', () => {
    cue('ferni:music-state', { state: 'playing', isAmbient: true });
    advance(6000);
    cue('ferni:memory-callback');
    expect(props()).toHaveLength(0);
    cue('ferni:game-started', { gameType: 'dice' });
    expect(props()).toHaveLength(1);
  });

  it('skips the handoff sparkle: the new persona arriving says it', () => {
    window.dispatchEvent(new CustomEvent('ferni:handoff-complete'));
    expect(props()).toHaveLength(0);
  });

  it('reduced motion: no glance and no movement, the prop and word fade in place', () => {
    reduced = true;
    cue('ferni:journal-entry');
    expect(glances).toHaveLength(0);
    const [prop] = props();
    expect(prop.querySelector('.sidekick-prop__word')?.textContent).toBe('Journal');
    advance(1000);
    const disc = prop.querySelector<HTMLElement>('.sidekick-prop__disc');
    for (const moved of [prop, disc])
      expect(moved?.style.transform ?? '').not.toMatch(/scale|rotate/);
    expect(prop.querySelector('svg > *')?.getAttribute('stroke-dashoffset')).toBeNull(); // no draw-on
  });

  it("switch off: today's floating icon, no glance, no prop", () => {
    localStorage.setItem('ferni:sidekick-acting', 'off');
    showSidekick({ icon: 'music' });
    expect(oldIcons()).toHaveLength(1);
    expect(props()).toHaveLength(0);
    expect(glances).toHaveLength(0);
  });
});

describe('propAllowed', () => {
  const none = { lastAt: null, lastByIcon: new Map<string, number>() };
  it('allows the first prop, holds back another inside the gap, allows it after', () => {
    expect(propAllowed('music', 0, none)).toBe(true);
    const after = { lastAt: 0, lastByIcon: new Map([['music', 0]]) };
    expect(propAllowed('bookmark', PROP_GAP_MS - 1, after)).toBe(false);
    expect(propAllowed('bookmark', PROP_GAP_MS, after)).toBe(true);
  });
  it('the same prop waits longer than the gap', () => {
    const after = { lastAt: 0, lastByIcon: new Map([['music', 0]]) };
    expect(propAllowed('music', PROP_GAP_MS, after)).toBe(false);
    expect(propAllowed('music', SAME_PROP_GAP_MS, after)).toBe(true);
  });
});
