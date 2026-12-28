/**
 * The living welcome face: on the sign-in gate, the first screen a new person
 * sees, Ferni is the same face as on the home screen and he is alive. He
 * breathes, blinks on the natural-blink schedule, and looks at the button
 * you point at or tab to, so the first thing he does is notice you.
 *
 * Off by default (the welcomeFace switch in config/motion-flags.ts). With it
 * off the gate keeps its still image. The face draws over that image, so the
 * first paint is unchanged either way.
 *
 * Expression is the eyes' shape and the body's motion only (Seth, 2026-12-08):
 * no mouth, no brows, the same plain eyes as the home avatar (index.html).
 * Under prefers-reduced-motion nothing moves (avatarMotionAllowed).
 *
 * @module ui/welcome-face
 */

import { ANIMATION_PRESET, DURATION, EASING } from '../../config/animation-constants.js';
import { isMotionFlagOn } from '../../config/motion-flags.js';
import { createBlinkScheduler, type BlinkWeight } from '../avatar-motion/blink-scheduler.js';
import { avatarMotionAllowed } from '../avatar-motion/motion-allowed.js';
import { BLINK_FRAMES, BLINK_TIMING } from '../avatar-motion/natural-blink.js';

export const WELCOME_FACE_CLASS = 'welcome-face';

/** How far the eyes travel toward a button, in the face's 100-unit viewBox. */
export const GLANCE_REACH = 4;

/** The body's breath: a slow swell this much larger at the top of the breath. */
export const BREATH_SCALE = 1.015;

/** The home avatar's face (index.html #coachAvatar): a round body and two plain eyes. */
export const WELCOME_FACE_SVG = `<svg class="${WELCOME_FACE_CLASS}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
  <circle class="welcome-face-body" cx="50" cy="50" r="50" fill="var(--persona-primary, var(--color-ferni))"/>
  <g class="welcome-face-eyes">
    <ellipse class="eye-main" cx="32" cy="50" rx="11" ry="14" fill="var(--color-ferni-on-primary)"/>
    <ellipse class="eye-main" cx="68" cy="50" rx="11" ry="14" fill="var(--color-ferni-on-primary)"/>
  </g>
</svg>`;

const FACE_CSS = `
.${WELCOME_FACE_CLASS} { position: absolute; inset: 0; width: 100%; height: 100%; }
/* As the home avatar's eyes: the lower lid stays put while a blink falls from the top */
.${WELCOME_FACE_CLASS} .eye-main { transform-origin: center 60%; }
`;

/** Where the eyes look to see `target` from `face`: a unit-capped offset in viewBox units. */
export function glanceOffset(face: DOMRect, target: DOMRect): { x: number; y: number } {
  const dx = target.left + target.width / 2 - (face.left + face.width / 2);
  const dy = target.top + target.height / 2 - (face.top + face.height / 2);
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1) return { x: 0, y: 0 };
  const round = (n: number): number => Math.round(n * 100) / 100;
  return { x: round((dx / length) * GLANCE_REACH), y: round((dy / length) * GLANCE_REACH) };
}

function ensureStyles(slot: HTMLElement): void {
  if (slot.ownerDocument.getElementById('welcome-face-styles')) return;
  const style = slot.ownerDocument.createElement('style');
  style.id = 'welcome-face-styles';
  style.textContent = FACE_CSS;
  slot.ownerDocument.head.appendChild(style);
}

/**
 * Brings the gate's face to life. `slot` holds the still image, `controls` the
 * gate's buttons. Returns a stop function; the face also stops by itself once
 * the gate leaves the page. With the switch off it does nothing.
 */
export function enlivenWelcomeFace(slot: HTMLElement, controls: HTMLElement): () => void {
  if (!isMotionFlagOn('welcomeFace')) return () => {};
  ensureStyles(slot);
  slot.style.position = 'relative';
  slot.insertAdjacentHTML('beforeend', WELCOME_FACE_SVG);
  const face = slot.querySelector<SVGSVGElement>(`.${WELCOME_FACE_CLASS}`);
  const eyes = face?.querySelector<SVGGElement>('.welcome-face-eyes');
  if (!face || !eyes) return () => {};

  const animations: Animation[] = [];
  if (avatarMotionAllowed('bodyDip') && typeof face.animate === 'function') {
    animations.push(
      face.animate([{ scale: '1' }, { scale: `${BREATH_SCALE}` }], {
        duration: ANIMATION_PRESET.BREATHING.duration / 2,
        easing: ANIMATION_PRESET.BREATHING.easing,
        direction: 'alternate',
        iterations: Infinity,
      })
    );
  }

  const blink = (weight: BlinkWeight): number => {
    for (const eye of Array.from(face.querySelectorAll('.eye-main'))) {
      if (typeof eye.animate === 'function')
        eye.animate(BLINK_FRAMES[weight], BLINK_TIMING[weight]);
    }
    return BLINK_TIMING[weight].duration;
  };
  const scheduler = createBlinkScheduler({
    blink,
    canBlink: () => !document.hidden && avatarMotionAllowed('blink'),
    heavy: () => false,
    busy: () => false,
    pace: () => 1,
    random: Math.random,
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });

  // One gaze at a time: the next glance starts where the last one is now, and replaces it.
  // Offsets are in viewBox units (CSS px on an SVG element are user units), so they scale.
  let gaze: Animation | undefined;
  const endGaze = (): void => {
    if (eyes.isConnected) gaze?.commitStyles();
    gaze?.cancel();
  };
  const look = (offset: { x: number; y: number }): void => {
    if (!avatarMotionAllowed('gazeShift') || typeof eyes.animate !== 'function') return;
    endGaze();
    gaze = eyes.animate([{ translate: `${offset.x}px ${offset.y}px` }], {
      duration: DURATION.MODERATE,
      easing: EASING.DECELERATE,
      fill: 'forwards',
    });
    scheduler.cue();
  };
  const onEnter = (event: Event): void => {
    const button = (event.target as Element | null)?.closest?.('button');
    if (button && controls.contains(button)) {
      look(glanceOffset(slot.getBoundingClientRect(), button.getBoundingClientRect()));
    }
  };
  const onLeave = (event: Event): void => {
    const next = (event as FocusEvent).relatedTarget as Element | null;
    if (!next?.closest?.('button') || !controls.contains(next)) look({ x: 0, y: 0 });
  };
  controls.addEventListener('pointerover', onEnter);
  controls.addEventListener('focusin', onEnter);
  controls.addEventListener('pointerout', onLeave);
  controls.addEventListener('focusout', onLeave);

  let watch: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    clearTimeout(watch);
    scheduler.stop();
    gaze?.cancel();
    for (const animation of animations.splice(0)) animation.cancel();
    controls.removeEventListener('pointerover', onEnter);
    controls.removeEventListener('focusin', onEnter);
    controls.removeEventListener('pointerout', onLeave);
    controls.removeEventListener('focusout', onLeave);
  };
  const watchGone = (): void => {
    if (!slot.isConnected) stop();
    else watch = setTimeout(watchGone, DURATION.ENTRANCE);
  };
  scheduler.start();
  watch = setTimeout(watchGone, DURATION.ENTRANCE);
  return stop;
}
