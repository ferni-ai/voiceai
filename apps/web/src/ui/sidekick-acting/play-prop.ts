/**
 * Ferni acts a sidekick out (the sidekickActing switch, sidekicks plan #4851).
 *
 * The choreography, from the research in the plan:
 * 1. His eyes go first (Johnston: eyes lead the action by about 3 frames), a
 *    glance toward where the prop will be, through the gaze module.
 * 2. ~150 ms later the prop appears tucked against his head, not floating
 *    beside it: a cream disc springs in (Apple: duration + small bounce) while
 *    the drawing draws itself on stroke by stroke (SF Symbols 7 Draw On).
 * 3. The prop does its one act (props.ts), then holds still.
 * 4. It draws itself off the same path and the disc fades.
 * Reduced motion: no glance and no movement, the prop and word fade in and out.
 *
 * Transforms and opacity only, except stroke-dashoffset on a 20 px drawing for
 * the ~0.4 s it draws on and off. One GSAP timeline owns the element, so the
 * one-at-a-time yield in avatar-sidekicks.ui.ts can kill it and fade it.
 *
 * @module ui/sidekick-acting/play-prop
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { gsap } from '../../utils/gsap-setup.js';
import { AVATAR_GLANCE_EVENT } from '../avatar-motion/gaze.js';
import { springEaseFn } from '../face/spring-easing.js';
import { ACTING_PROPS, innerPaths, type ActingProp, type PropAct } from './props.js';

/** The eyes lead the prop by this long. */
export const EYES_LEAD_MS = DURATION.FAST;
/** Where the eyes glance: up and toward the prop, in gaze pixels. */
const GLANCE = { x: 3.5, y: -3 };
/** The disc's spring: settles in about half a second with a small overshoot (bounce ~0.2). */
const DISC_SPRING = springEaseFn({ omega: 13, zeta: 0.7 });
const STYLE_ID = 'sidekick-acting-styles';
const s = (ms: number): number => ms / 1000;

export interface ActedProp {
  element: HTMLElement;
  timeline: gsap.core.Timeline;
}

export interface ActOptions {
  icon: string;
  /** The sidekick's own drawing, used when the icon has no acted prop. */
  svg: string;
  slot: 'left' | 'right';
  durationMs: number;
  container: HTMLElement;
  reducedMotion: boolean;
  onDone: (element: HTMLElement) => void;
}

function propFor(icon: string, svg: string): ActingProp {
  return ACTING_PROPS[icon] ?? { paths: innerPaths(svg), act: 'breathe' };
}

function build(prop: ActingProp, slot: 'left' | 'right'): HTMLElement {
  const el = document.createElement('div');
  el.className = `sidekick-prop sidekick-prop--${slot}`;
  el.innerHTML =
    `<span class="sidekick-prop__disc"><span class="sidekick-prop__halo"></span>` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="round" stroke-linejoin="round">${prop.paths}</svg></span>`;
  el.querySelectorAll('svg > *').forEach((shape) => shape.setAttribute('pathLength', '1'));
  if (prop.wordKey) {
    const word = document.createElement('span');
    word.className = 'sidekick-prop__word';
    word.textContent = t(prop.wordKey);
    el.appendChild(word);
  }
  return el;
}

/** The one small act, added to `tl` at `at` seconds. Transforms and opacity only. */
function addAct(tl: gsap.core.Timeline, el: Element, act: PropAct, at: number, side: number): void {
  const halo = el.querySelector('.sidekick-prop__halo');
  switch (act) {
    case 'settle':
      tl.to(el, { y: 3, duration: 0.12, ease: 'power2.in' }, at).to(el, {
        y: 0,
        duration: s(DISC_SPRING.durationMs),
        ease: DISC_SPRING.ease,
      });
      break;
    case 'bob':
      tl.to(
        el,
        { y: -3, rotation: -8 * side, duration: 0.3, ease: 'sine.inOut', yoyo: true, repeat: 3 },
        at
      );
      break;
    case 'tumble':
      tl.to(el, { rotation: 360 * side, duration: 0.6, ease: 'power3.out' }, at)
        .set(el, { rotation: 0 })
        .to(el, { scaleX: 1.1, scaleY: 0.9, duration: 0.08, ease: 'power2.out' })
        .to(el, {
          scaleX: 1,
          scaleY: 1,
          duration: s(DISC_SPRING.durationMs),
          ease: DISC_SPRING.ease,
        });
      break;
    case 'scribble':
      tl.to(
        el,
        { rotation: 9, x: 1.5, duration: 0.09, ease: 'sine.inOut', yoyo: true, repeat: 5 },
        at
      );
      break;
    case 'glow':
      if (halo)
        tl.to(halo, { opacity: 0.85, duration: 0.15, ease: 'power2.out' }, at).to(halo, {
          opacity: 0.3,
          duration: 0.6,
          ease: 'sine.out',
        });
      break;
    case 'sway':
      tl.to(el, { rotation: -12, duration: 0.5, ease: 'sine.inOut' }, at)
        .to(el, { rotation: 10, duration: 0.7, ease: 'sine.inOut' })
        .to(el, { rotation: 0, duration: 0.6, ease: 'sine.out' });
      break;
    case 'breathe':
      tl.to(el, { scale: 1.12, duration: 1.2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, at);
      break;
  }
}

/** Mounts and plays one acted prop. The caller makes sure the stage is empty. */
export function playActedProp(opts: ActOptions): ActedProp {
  injectStyles();
  const prop = propFor(opts.icon, opts.svg);
  const el = build(prop, opts.slot);
  opts.container.appendChild(el);
  const shapes = Array.from(el.querySelectorAll('svg > *'));
  const word = el.querySelector('.sidekick-prop__word');
  const disc = el.querySelector('.sidekick-prop__disc') ?? el; // moves; the word stays level
  const side = opts.slot === 'left' ? -1 : 1;
  const tl = gsap.timeline({ onComplete: () => opts.onDone(el) });

  if (opts.reducedMotion) {
    const fade = s(DURATION.NORMAL);
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: fade }).to(
      el,
      { opacity: 0, duration: fade },
      s(Math.max(opts.durationMs, 600)) - fade
    );
    return { element: el, timeline: tl };
  }

  window.dispatchEvent(
    new CustomEvent(AVATAR_GLANCE_EVENT, {
      detail: { x: GLANCE.x * side, y: GLANCE.y, holdMs: EYES_LEAD_MS + DURATION.MODERATE * 1.5 },
    })
  );

  const lead = s(EYES_LEAD_MS);
  const drawEach = s(DURATION.MODERATE);
  const stagger = 0.07;
  tl.set(el, { opacity: 0 });
  tl.set(disc, { scale: 0.6, rotation: -10 * side });
  tl.set(shapes, { attr: { 'stroke-dasharray': 1, 'stroke-dashoffset': 1 } });
  tl.to(el, { opacity: 1, duration: s(DURATION.FAST), ease: 'power1.out' }, lead);
  tl.to(
    disc,
    { scale: 1, rotation: 0, duration: s(DISC_SPRING.durationMs), ease: DISC_SPRING.ease },
    lead
  );
  tl.to(
    shapes,
    { attr: { 'stroke-dashoffset': 0 }, duration: drawEach, ease: 'power2.out', stagger },
    lead + 0.08
  );
  if (word)
    tl.fromTo(
      word,
      { opacity: 0, y: 4 },
      { opacity: 1, y: 0, duration: s(DURATION.SLOW) },
      lead + 0.3
    );

  const drawnAt = lead + 0.08 + drawEach + stagger * (shapes.length - 1);
  addAct(tl, disc, prop.act, drawnAt, side);

  const exitAt = Math.max(s(opts.durationMs) - s(DURATION.SLOW), tl.duration() + 0.4);
  tl.to(
    shapes,
    {
      attr: { 'stroke-dashoffset': 1 },
      duration: s(DURATION.SLOW),
      ease: 'power2.in',
      stagger: { each: 0.05, from: 'end' },
    },
    exitAt
  );
  tl.to(disc, { scale: 0.85, duration: s(DURATION.SLOW), ease: 'power2.in' }, exitAt + 0.1);
  tl.to(el, { opacity: 0, duration: s(DURATION.SLOW), ease: 'power2.in' }, exitAt + 0.1);
  return { element: el, timeline: tl };
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.sidekick-prop { position: absolute; top: 0; width: 30px; height: 30px; pointer-events: none; }
.sidekick-prop__disc {
  position: absolute; inset: 0; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: var(--color-natural-paper-cream);
  box-shadow: var(--shadow-sm);
}
.sidekick-prop--right { left: 78%; }
.sidekick-prop--left { right: 78%; }
.sidekick-prop--right .sidekick-prop__disc { transform-origin: 20% 80%; }
.sidekick-prop--left .sidekick-prop__disc { transform-origin: 80% 80%; }
.sidekick-prop--right .sidekick-prop__word { left: calc(100% + 4px); }
.sidekick-prop--left .sidekick-prop__word { right: calc(100% + 4px); }
.sidekick-prop svg { width: 18px; height: 18px; position: relative; stroke: var(--persona-primary); } /* a graphic on cream, not text */
.sidekick-prop__halo {
  position: absolute; inset: -6px; border-radius: 50%; opacity: 0;
  background: radial-gradient(circle, var(--color-semantic-warning) 0%, transparent 70%);
}
.sidekick-prop__word {
  position: absolute; top: 50%; translate: 0 -50%; white-space: nowrap;
  font: 600 11px/1 var(--font-sans, system-ui); color: var(--color-natural-ink);
  background: var(--color-natural-paper-cream); padding: 3px 7px; border-radius: 999px;
}
`;
  document.head.appendChild(style);
}
