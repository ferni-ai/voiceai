/**
 * The living welcome face (welcomeFace switch): the sign-in gate's Ferni is the
 * home avatar's face, alive. He breathes, blinks and looks at the button you
 * point at or tab to. Off, the gate keeps its still image and nothing runs.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION_FLAG_KEYS } from '../../../src/config/motion-flags.js';
import { BLINK_FRAMES } from '../../../src/ui/avatar-motion/natural-blink.js';
import {
  BREATH_SCALE,
  GLANCE_REACH,
  WELCOME_FACE_CLASS,
  enlivenWelcomeFace,
  glanceOffset,
} from '../../../src/ui/welcome-face/index.js';

const REDUCED = '(prefers-reduced-motion: reduce)';
const originalMatchMedia = window.matchMedia;

function setReducedMotion(reduced: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: query === REDUCED ? reduced : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

interface Call {
  el: Element;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  animation: { cancel: ReturnType<typeof vi.fn>; commitStyles: ReturnType<typeof vi.fn> };
}
let calls: Call[] = [];

function rect(left: number, top: number, size: number): DOMRect {
  return {
    left,
    top,
    width: size,
    height: size,
    right: left + size,
    bottom: top + size,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function mountGate(): { slot: HTMLElement; controls: HTMLElement; talk: HTMLButtonElement } {
  document.body.innerHTML = `<div class="sign-in-gate-logo"><img src="/ferni-avatar.svg" alt="Ferni"></div>
    <div class="sign-in-gate-buttons"><button class="talk">Talk to Ferni</button><button class="google">Google</button></div>`;
  const slot = document.querySelector<HTMLElement>('.sign-in-gate-logo')!;
  const controls = document.querySelector<HTMLElement>('.sign-in-gate-buttons')!;
  const talk = controls.querySelector<HTMLButtonElement>('.talk')!;
  slot.getBoundingClientRect = () => rect(100, 100, 100);
  talk.getBoundingClientRect = () => rect(100, 400, 100);
  return { slot, controls, talk };
}

const eyeCalls = (): Call[] => calls.filter((c) => c.el.matches('.eye-main'));
const lookCalls = (): Call[] => calls.filter((c) => c.el.matches('.welcome-face-eyes'));

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  setReducedMotion(false);
  Element.prototype.animate = function (this: Element, frames, options) {
    const animation = { cancel: vi.fn(), commitStyles: vi.fn() };
    calls.push({
      el: this,
      frames: frames as Keyframe[],
      options: options as KeyframeAnimationOptions,
      animation,
    });
    return animation as unknown as Animation;
  };
});

afterEach(() => {
  localStorage.removeItem(MOTION_FLAG_KEYS.welcomeFace);
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('welcomeFace switch off', () => {
  it('leaves the still image alone and runs nothing', () => {
    const { slot, controls, talk } = mountGate();
    enlivenWelcomeFace(slot, controls)();
    talk.dispatchEvent(new Event('pointerover', { bubbles: true }));
    vi.advanceTimersByTime(20_000);
    expect(slot.querySelector(`.${WELCOME_FACE_CLASS}`)).toBeNull();
    expect(slot.querySelector('img')).not.toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('welcomeFace switch on', () => {
  beforeEach(() => localStorage.setItem(MOTION_FLAG_KEYS.welcomeFace, 'on'));

  it('draws the face over the still image, which stays for the first paint', () => {
    const { slot, controls } = mountGate();
    enlivenWelcomeFace(slot, controls);
    expect(slot.querySelector(`svg.${WELCOME_FACE_CLASS}`)).not.toBeNull();
    expect(slot.querySelector('img')).not.toBeNull();
    expect(slot.lastElementChild?.matches(`.${WELCOME_FACE_CLASS}`)).toBe(true);
  });

  it('has the home avatar’s eyes exactly: same places and sizes, no pupils or sparkles', () => {
    const { slot, controls } = mountGate();
    enlivenWelcomeFace(slot, controls);
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
    const home = /<svg id="avatarEyes"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '';
    const shape = (s: string): string[] =>
      [...s.matchAll(/<ellipse[^>]*cx="(\d+)" cy="(\d+)" rx="(\d+)" ry="(\d+)"/g)].map((m) =>
        m.slice(1).join(',')
      );
    const face = slot.querySelector(`.${WELCOME_FACE_CLASS}`)!.outerHTML;
    expect(shape(home)).toHaveLength(2);
    expect(shape(face)).toEqual(shape(home));
    expect(slot.querySelectorAll(`.${WELCOME_FACE_CLASS} circle`)).toHaveLength(1); // the body, nothing else
  });

  it('breathes: a slow swell to BREATH_SCALE and back, forever', () => {
    const { slot, controls } = mountGate();
    enlivenWelcomeFace(slot, controls);
    const breath = calls.find((c) => c.el.matches(`.${WELCOME_FACE_CLASS}`));
    expect(breath?.frames).toEqual([{ scale: '1' }, { scale: `${BREATH_SCALE}` }]);
    expect(breath?.options.iterations).toBe(Infinity);
    expect(breath?.options.direction).toBe('alternate');
  });

  it('blinks on the natural-blink schedule, both eyes, with the approved blink', () => {
    const { slot, controls } = mountGate();
    enlivenWelcomeFace(slot, controls);
    expect(eyeCalls()).toHaveLength(0);
    vi.advanceTimersByTime(9_000); // the longest gap between blinks is 8 s
    expect(eyeCalls().length).toBeGreaterThanOrEqual(2);
    expect(eyeCalls()[0]!.frames).toEqual(BLINK_FRAMES.light);
  });

  it('looks at the button you point at, and back when you leave', () => {
    const { slot, controls, talk } = mountGate();
    enlivenWelcomeFace(slot, controls);
    talk.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(lookCalls()[0]?.frames).toEqual([{ translate: `0px ${GLANCE_REACH}px` }]);
    talk.dispatchEvent(new Event('pointerout', { bubbles: true }));
    expect(lookCalls()[1]?.frames).toEqual([{ translate: '0px 0px' }]);
  });

  it('keeps one glance at a time: each new glance takes over from where the last one is', () => {
    const { slot, controls, talk } = mountGate();
    enlivenWelcomeFace(slot, controls);
    for (let i = 0; i < 5; i++) {
      talk.dispatchEvent(new Event('pointerover', { bubbles: true }));
      talk.dispatchEvent(new Event('pointerout', { bubbles: true }));
    }
    const glances = lookCalls();
    expect(glances).toHaveLength(10);
    for (const earlier of glances.slice(0, -1)) {
      expect(earlier.animation.commitStyles).toHaveBeenCalledTimes(1);
      expect(earlier.animation.cancel).toHaveBeenCalledTimes(1);
    }
    expect(glances.at(-1)!.animation.cancel).not.toHaveBeenCalled();
  });

  it('looks at the button you tab to', () => {
    const { slot, controls, talk } = mountGate();
    enlivenWelcomeFace(slot, controls);
    talk.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(lookCalls()[0]?.frames).toEqual([{ translate: `0px ${GLANCE_REACH}px` }]);
  });

  it('holds still under reduced motion: no breath, no blink, no glance', () => {
    setReducedMotion(true);
    const { slot, controls, talk } = mountGate();
    enlivenWelcomeFace(slot, controls);
    talk.dispatchEvent(new Event('pointerover', { bubbles: true }));
    vi.advanceTimersByTime(20_000);
    expect(slot.querySelector(`.${WELCOME_FACE_CLASS}`)).not.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('stops by itself once the gate leaves the page', () => {
    const { slot, controls } = mountGate();
    enlivenWelcomeFace(slot, controls);
    slot.remove();
    vi.advanceTimersByTime(2_000);
    const after = eyeCalls().length;
    vi.advanceTimersByTime(30_000);
    expect(eyeCalls().length).toBe(after);
  });
});

describe('welcome face stop', () => {
  it('leaves no timer or glance running once stopped', () => {
    localStorage.setItem(MOTION_FLAG_KEYS.welcomeFace, 'on');
    const { slot, controls, talk } = mountGate();
    const stop = enlivenWelcomeFace(slot, controls);
    talk.dispatchEvent(new Event('pointerover', { bubbles: true }));
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(lookCalls()[0]!.animation.cancel).toHaveBeenCalled();
  });
});

describe('glanceOffset', () => {
  it('points GLANCE_REACH units toward the target', () => {
    const { x, y } = glanceOffset(rect(0, 0, 100), rect(300, 400, 100));
    expect(x).toBeCloseTo(GLANCE_REACH * 0.6);
    expect(y).toBeCloseTo(GLANCE_REACH * 0.8);
  });

  it('stays centred on a target at the same place, or with no size', () => {
    expect(glanceOffset(rect(0, 0, 100), rect(0, 0, 100))).toEqual({ x: 0, y: 0 });
    expect(glanceOffset(rect(0, 0, 100), rect(Number.NaN, 0, 100))).toEqual({ x: 0, y: 0 });
  });
});

describe('the gate', () => {
  it('brings its logo to life with its own buttons', () => {
    const gate = readFileSync(resolve(__dirname, '../../../src/ui/sign-in-gate.ui.ts'), 'utf8');
    expect(gate).toMatch(/enlivenWelcomeFace\(logoDiv, buttonsDiv\)/);
  });
});
