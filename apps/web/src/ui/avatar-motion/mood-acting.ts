/**
 * Mood acting: Ferni's whole head acts out each mood (mood-acts.ts holds the
 * table). On each expression the eyes move to where the mood looks, and
 * EYES_LEAD_MS later the head springs to the mood's pose on the mood's own
 * spring, after a small anticipation squash and, for a few moods, a gesture.
 *
 * The head and the eyes each get one compositor transform layer, so this
 * stacks on breathing, the speaking pulse, the spring body and speech beats
 * instead of replacing them. The head returns to rest while the crisis face is
 * held or under reduced motion (avatarMotionAllowed('moodPosture')).
 *
 * Off by default: the moodActing switch in config/motion-flags.ts. How much he
 * acts is ferni:mood-acting-strength (gentle, lively or bold; lively if unset),
 * read once when it starts.
 *
 * @module ui/avatar-motion/mood-acting
 */

import { isMotionFlagOn } from '../../config/motion-flags.js';
import { createLogger } from '../../utils/logger.js';
import { addTransformLayer, type TransformLayer } from './compositor.js';
import {
  EYES_LEAD_MS,
  MOOD_ACTING_STRENGTH_KEY,
  actKicks,
  moodActFor,
  moodNameFor,
  strengthScale,
  type MoodActName,
} from './mood-acts.js';
import { avatarMotionAllowed } from './motion-allowed.js';
import { setMoodActor } from './mood-acting-hook.js';
import { SPRING_BODY_TURN_EVENT, springTurnFrom } from './spring-body.js';
import {
  isAtRest,
  squashScales,
  stepSpring,
  type SpringParams,
  type SpringState,
} from './spring.js';
import { talkPeaks, type TalkCue } from './talk-acts.js';

const log = createLogger('MoodActing');

/** Squash and stretch settle on their own quick spring, whatever the mood's tempo. */
const STRETCH_SPRING: SpringParams = { omega: 16, zeta: 0.3 };
/** The eyes settle a little quicker than any head. */
const EYES_SPRING: SpringParams = { omega: 15, zeta: 0.6 };

export interface MoodActingDeps {
  head: Element;
  eyes: Element | null;
  /** False while the head must stay at rest (crisis hold, reduced motion). */
  allowed(): boolean;
  /** 0.6, 1 or 1.4: the chosen strength. */
  scale(): number;
  now(): number;
  raf(cb: () => void): number;
  caf(id: number): void;
  schedule(fn: () => void, ms: number): void;
}

export interface MoodActing {
  act(expression: string): void;
  /** A conversation moment (beat, nod, turn) at round 2 size; `level` is a beat's strength. */
  cue(kind: TalkCue, level?: number): void;
  dispose(): void;
}

interface Channel {
  state: SpringState;
  target: number;
  params: SpringParams;
}

const channel = (params: SpringParams): Channel => ({ state: { x: 0, v: 0 }, target: 0, params });

/** The head's transform: lengths are fractions of `size` px, kept on the ground while it squashes. */
export function headTransform(
  x: number,
  y: number,
  rotateDeg: number,
  stretch: number,
  size: number
): string {
  const { sx, sy } = squashScales(stretch);
  const ground = ((1 - sy) * size) / 2;
  return `translate(${(x * size).toFixed(2)}px, ${(y * size + ground).toFixed(2)}px) rotate(${rotateDeg.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
}

/**
 * How far a spring at rest swings, per unit of kick velocity / omega: the first
 * peak of x(t) = (v/ωd)·e^(−ζωt)·sin(ωd·t), or 1/e once critically damped.
 */
export function firstPeakRatio({ omega, zeta }: SpringParams): number {
  if (zeta >= 1 || omega <= 0) return Math.exp(-1);
  const damped = Math.sqrt(1 - zeta * zeta);
  return Math.exp((-zeta * Math.atan2(damped, zeta)) / damped);
}

export function createMoodActing(deps: MoodActingDeps): MoodActing {
  const head = { x: channel(EYES_SPRING), y: channel(EYES_SPRING), r: channel(EYES_SPRING) };
  const stretch = channel(STRETCH_SPRING);
  const gaze = { x: channel(EYES_SPRING), y: channel(EYES_SPRING) };
  const all = [head.x, head.y, head.r, stretch, gaze.x, gaze.y];
  const headLayer: TransformLayer = addTransformLayer(deps.head);
  const eyesLayer: TransformLayer | null = deps.eyes ? addTransformLayer(deps.eyes) : null;
  let size = 0;
  let frameId: number | null = null;
  let last = 0;
  let generation = 0;

  const write = (): void => {
    headLayer.set(
      headTransform(head.x.state.x, head.y.state.x, head.r.state.x, stretch.state.x, size)
    );
    eyesLayer?.set(
      `translate(${(gaze.x.state.x * size).toFixed(2)}px, ${(gaze.y.state.x * size).toFixed(2)}px)`
    );
  };

  const frame = (): void => {
    const t = deps.now();
    const dt = (t - last) / 1000;
    last = t;
    // Still laying out when it woke: measure again once the head has a size.
    if (size === 0) size = deps.head.getBoundingClientRect().height;
    let resting = true;
    for (const c of all) {
      c.state = stepSpring(c.state, c.target, c.params, dt);
      if (isAtRest(c.state, c.target)) c.state = { x: c.target, v: 0 };
      else resting = false;
    }
    write();
    frameId = resting ? null : deps.raf(frame);
  };

  const wake = (): void => {
    if (frameId !== null) return;
    size = deps.head.getBoundingClientRect().height;
    last = deps.now();
    frameId = deps.raf(frame);
  };

  /** Runs fn after ms unless a newer act or a dispose came first. */
  const later = (fn: () => void, ms: number): void => {
    const gen = generation;
    const run = (): void => {
      if (gen === generation) fn();
    };
    if (ms <= 0) run();
    else deps.schedule(run, ms);
  };

  const rest = (): void => {
    for (const c of all) c.target = 0;
    wake();
  };

  let mood: MoodActName = 'neutral';
  let beatSide: 1 | -1 = 1;

  /** Kicks a channel at rest so its spring's first swing peaks at `peak`. */
  const kickTo = (c: Channel, peak: number): void => {
    if (peak === 0) return;
    c.state = { ...c.state, v: c.state.v + (peak * c.params.omega) / firstPeakRatio(c.params) };
  };

  const cue = (kind: TalkCue, level = 0.5): void => {
    if (!deps.allowed()) return;
    if (kind === 'beat') beatSide = beatSide === 1 ? -1 : 1;
    const p = talkPeaks(kind, mood, level, beatSide, deps.scale());
    kickTo(head.y, p.y);
    kickTo(head.r, p.rotateDeg);
    kickTo(stretch, p.stretch);
    wake();
  };

  const act = (expression: string): void => {
    generation++;
    mood = moodNameFor(expression);
    if (!deps.allowed()) {
      rest();
      return;
    }
    const a = moodActFor(expression);
    const s = deps.scale();
    gaze.x.target = a.gazeX;
    gaze.y.target = a.gazeY;
    wake();
    later(() => {
      for (const c of [head.x, head.y, head.r]) c.params = a.spring;
      head.x.target = a.x * s;
      head.y.target = a.y * s;
      head.r.target = a.rotateDeg * s;
      stretch.target = a.stretch * s;
      wake();
    }, EYES_LEAD_MS);
    for (const k of actKicks(a, s)) {
      later(() => {
        const c = k.part === 'y' ? head.y : stretch;
        c.state = { ...c.state, v: c.state.v + k.velocity };
        wake();
      }, EYES_LEAD_MS + k.atMs);
    }
  };

  const onHidden = (): void => {
    if (typeof document === 'undefined' || !document.hidden) return;
    generation++;
    if (frameId !== null) deps.caf(frameId);
    frameId = null;
    for (const c of all) c.state = { x: c.target, v: 0 };
    write();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHidden);

  return {
    act,
    cue,
    dispose() {
      generation++;
      if (frameId !== null) deps.caf(frameId);
      frameId = null;
      if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', onHidden);
      headLayer.dispose();
      eyesLayer?.dispose();
    },
  };
}

export function isMoodActingEnabled(): boolean {
  return isMotionFlagOn('moodActing');
}

function chosenScale(): number {
  try {
    return strengthScale(localStorage.getItem(MOOD_ACTING_STRENGTH_KEY));
  } catch (error) {
    log.debug('Strength override unreadable, using the default', { error });
    return strengthScale(null);
  }
}

let active: MoodActing | null = null;
let activeHead: Element | null = null;

export { moodActing } from './mood-acting-hook.js';

/** Starts mood acting when the switch is on; returns whether it runs. */
export function initMoodActing(): boolean {
  if (!isMoodActingEnabled()) return false;
  // A rebuilt avatar (hot reload, persona swap) needs a fresh binding.
  if (active && activeHead?.isConnected) return true;
  disposeMoodActing();
  const head =
    document.querySelector('#coach .avatar-container') ??
    document.querySelector('.avatar-container');
  if (!head || typeof head.animate !== 'function') {
    log.warn('Avatar not found or Web Animations unavailable; mood acting off');
    return false;
  }
  const scale = chosenScale();
  activeHead = head;
  active = createMoodActing({
    head,
    eyes: head.querySelector('.avatar-eyes'),
    allowed: () => avatarMotionAllowed('moodPosture'),
    scale: () => scale,
    now: () => performance.now(),
    raf: (cb) => requestAnimationFrame(cb),
    caf: (id) => cancelAnimationFrame(id),
    schedule: (fn, ms) => void setTimeout(fn, ms),
  });
  setMoodActor({
    act: (e) => active?.act(e),
    cue: (kind, level) => active?.cue(kind, level),
  });
  window.addEventListener(SPRING_BODY_TURN_EVENT, onTurn);
  log.info('Mood acting on', { scale });
  return true;
}

/** He lifts as his turn starts and leans in as yours does. */
function onTurn(e: Event): void {
  const speaker: unknown =
    e instanceof CustomEvent ? (e.detail as { speaker?: unknown } | null)?.speaker : undefined;
  const turn = springTurnFrom(speaker);
  if (turn === 'ferni') active?.cue('turnFerni');
  else if (turn === 'user') active?.cue('turnUser');
}

export function disposeMoodActing(): void {
  if (typeof window !== 'undefined') window.removeEventListener(SPRING_BODY_TURN_EVENT, onTurn);
  setMoodActor(null);
  active?.dispose();
  active = null;
  activeHead = null;
}
