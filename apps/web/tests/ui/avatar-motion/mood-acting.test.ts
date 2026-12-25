/**
 * Mood acting (behind ferni:mood-acting, off by default): the eyes look before
 * the head moves, each mood has its pose and its own tempo, joy hops and
 * sadness sinks, squash stays within 5%, the head rests while motion is not
 * allowed, strength scales the acting, and the loop sleeps at rest.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MOTION_FLAG_KEYS } from '../../../src/config/motion-flags.js';

vi.mock('../../../src/utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { startMoodActing } from '../../../src/ui/avatar-motion/mood-acting-hook.js';
import {
  createMoodActing,
  disposeMoodActing,
  initMoodActing,
  moodActing,
} from '../../../src/ui/avatar-motion/mood-acting.js';
import {
  EYES_LEAD_MS,
  MOOD_ACTS,
  moodActFor,
  strengthScale,
} from '../../../src/ui/avatar-motion/mood-acts.js';

const SIZE = 100;

interface Recorded {
  transforms: string[];
  animate: ReturnType<typeof vi.fn>;
}

/** jsdom has no Web Animations: record each transform the layer shows. */
function stubAnimate(el: Element): Recorded {
  const rec: Recorded = { transforms: [], animate: vi.fn() };
  const take = (frames: Keyframe[]) => {
    const t = frames.find((f) => typeof f.transform === 'string')?.transform;
    if (typeof t === 'string') rec.transforms.push(t);
  };
  rec.animate.mockImplementation((frames: Keyframe[]) => {
    take(frames);
    return { effect: { setKeyframes: take }, cancel: vi.fn() };
  });
  Object.defineProperty(el, 'animate', { value: rec.animate, configurable: true });
  return rec;
}

interface Pose {
  x: number;
  y: number;
  r: number;
  sx: number;
  sy: number;
}
function pose(t: string | undefined): Pose {
  const n = (re: RegExp, i = 1): number => Number(re.exec(t ?? '')?.[i] ?? 0);
  const scale = /scale\(([-\d.e]+), ([-\d.e]+)\)/;
  return {
    x: n(/translate\(([-\d.e]+)px/),
    y: n(/translate\([-\d.e]+px, ([-\d.e]+)px/),
    r: n(/rotate\(([-\d.e]+)deg/),
    sx: scale.test(t ?? '') ? n(scale, 1) : 1,
    sy: scale.test(t ?? '') ? n(scale, 2) : 1,
  };
}
const last = (rec: Recorded): Pose => pose(rec.transforms[rec.transforms.length - 1]);

function fakeClock() {
  let t = 0;
  let nextId = 1;
  const frames = new Map<number, () => void>();
  const timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => t,
    raf: (cb: () => void) => {
      frames.set(nextId, cb);
      return nextId++;
    },
    caf: (id: number) => void frames.delete(id),
    schedule: (fn: () => void, ms: number) => void timers.push({ at: t + ms, fn }),
    get pendingFrames() {
      return frames.size;
    },
    advance(ms: number, onFrame?: () => void) {
      const end = t + ms;
      while (t < end) {
        t = Math.min(end, t + 1000 / 60);
        for (const timer of timers.filter((x) => x.at <= t)) {
          timers.splice(timers.indexOf(timer), 1);
          timer.fn();
        }
        const due = [...frames.values()];
        frames.clear();
        for (const cb of due) cb();
        onFrame?.();
      }
    },
  };
}

function setup(opts: { scale?: number } = {}) {
  const head = document.createElement('div');
  const eyes = document.createElement('div');
  head.appendChild(eyes);
  head.getBoundingClientRect = () => ({ height: SIZE, width: SIZE }) as DOMRect;
  const headRec = stubAnimate(head);
  const eyesRec = stubAnimate(eyes);
  const clock = fakeClock();
  let allowed = true;
  const acting = createMoodActing({
    head,
    eyes,
    allowed: () => allowed,
    scale: () => opts.scale ?? 1,
    now: clock.now,
    raf: clock.raf,
    caf: clock.caf,
    schedule: clock.schedule,
  });
  return {
    headEl: head,
    headRec,
    eyesRec,
    clock,
    acting,
    block: () => {
      allowed = false;
    },
  };
}

describe('mood acts table', () => {
  it('maps related expressions onto a mood and anything unknown to neutral', () => {
    expect(moodActFor('holdingSpace')).toBe(MOOD_ACTS.empathetic);
    expect(moodActFor('celebrating')).toBe(MOOD_ACTS.delighted);
    expect(moodActFor('not-a-feeling')).toBe(MOOD_ACTS.neutral);
  });

  it('reads the strength names and falls back to lively', () => {
    expect(strengthScale('gentle')).toBe(0.6);
    expect(strengthScale('bold')).toBe(1.4);
    expect(strengthScale('loud')).toBe(1);
    expect(strengthScale(null)).toBe(1);
  });
});

describe('createMoodActing', () => {
  it('the eyes look first, then the head follows', () => {
    const { headRec, eyesRec, clock, acting } = setup();
    acting.act('curious');
    clock.advance(EYES_LEAD_MS - 40);
    expect(last(eyesRec).x).toBeGreaterThan(0.5);
    expect(Math.abs(last(headRec).r)).toBeLessThan(0.01);
    clock.advance(900);
    expect(last(headRec).r).toBeGreaterThan(MOOD_ACTS.curious.rotateDeg * 0.8);
  });

  it('still moves when the head had no size yet as it woke', () => {
    const s = setup();
    let height = 0;
    const el = s.headEl;
    el.getBoundingClientRect = () => ({ height, width: height }) as DOMRect;
    s.acting.act('sad');
    s.clock.advance(50);
    height = SIZE;
    s.clock.advance(4000);
    expect(last(s.headRec).y).toBeGreaterThan(MOOD_ACTS.sad.y * SIZE * 0.9);
  });

  it('sadness sinks and joy hops before settling', () => {
    const sad = setup();
    sad.acting.act('sad');
    sad.clock.advance(4000);
    expect(last(sad.headRec).y).toBeGreaterThan(MOOD_ACTS.sad.y * SIZE * 0.9);

    const joy = setup();
    let highest = 0;
    joy.acting.act('delighted');
    joy.clock.advance(1500, () => {
      highest = Math.min(highest, last(joy.headRec).y);
    });
    expect(highest).toBeLessThan(-5);
    joy.clock.advance(3000);
    expect(last(joy.headRec).y).toBeCloseTo(MOOD_ACTS.delighted.y * SIZE, 0);
  });

  it('heavy moods move slower than light ones', () => {
    const reach = (expression: 'sad' | 'curious', axis: 'y' | 'r', target: number): number => {
      const s = setup();
      let at = -1;
      let t = 0;
      s.acting.act(expression);
      s.clock.advance(4000, () => {
        t += 1000 / 60;
        if (at < 0 && Math.abs(last(s.headRec)[axis]) >= Math.abs(target) * 0.8) at = t;
      });
      return at;
    };
    const curiousMs = reach('curious', 'r', MOOD_ACTS.curious.rotateDeg);
    const sadMs = reach('sad', 'y', MOOD_ACTS.sad.y * SIZE);
    expect(curiousMs).toBeGreaterThan(0);
    expect(sadMs).toBeGreaterThan(curiousMs * 1.5);
  });

  it('never squashes or stretches past 5%', () => {
    const { headRec, clock, acting } = setup({ scale: 1.4 });
    for (const e of ['surprised', 'delighted', 'sad', 'sleepy']) {
      acting.act(e);
      clock.advance(800);
    }
    for (const t of headRec.transforms) {
      const p = pose(t);
      expect(Math.abs(p.sy - 1)).toBeLessThanOrEqual(0.0501);
      expect(Math.abs(p.sx - 1)).toBeLessThanOrEqual(0.06);
    }
  });

  it('strength scales the acting', () => {
    const lively = setup();
    const bold = setup({ scale: 1.4 });
    for (const s of [lively, bold]) {
      s.acting.act('thinking');
      s.clock.advance(4000);
    }
    expect(last(bold.headRec).r / last(lively.headRec).r).toBeCloseTo(1.4, 1);
  });

  it('returns to rest when motion is not allowed (crisis hold, reduced motion)', () => {
    const { headRec, eyesRec, clock, acting, block } = setup();
    acting.act('curious');
    clock.advance(2000);
    expect(last(headRec).r).toBeGreaterThan(5);
    block();
    acting.act('holdingSpace');
    clock.advance(4000);
    expect(Math.abs(last(headRec).r)).toBeLessThan(0.01);
    expect(Math.abs(last(headRec).y)).toBeLessThan(0.01);
    expect(Math.abs(last(eyesRec).x)).toBeLessThan(0.01);
  });

  it('stops asking for frames once settled', () => {
    const { clock, acting } = setup();
    acting.act('warm');
    clock.advance(6000);
    expect(clock.pendingFrames).toBe(0);
  });
});

describe('talk acting (beats, nods, turns at round 2 size)', () => {
  /** The furthest the head gets from its pose on one axis while the cue plays. */
  const reach = (
    expression: string,
    cue: Parameters<ReturnType<typeof setup>['acting']['cue']>,
    axis: 'y' | 'r',
    scale = 1
  ): number => {
    const s = setup({ scale });
    s.acting.act(expression);
    s.clock.advance(4000);
    const rest = last(s.headRec)[axis];
    let far = 0;
    s.acting.cue(...cue);
    s.clock.advance(1200, () => {
      const d = last(s.headRec)[axis] - rest;
      if (Math.abs(d) > Math.abs(far)) far = d;
    });
    return far;
  };

  it('a beat on his own words dips the head a few px and tilts it, not 1-2 px', () => {
    const dip = reach('neutral', ['beat', 1], 'y');
    expect(dip).toBeGreaterThan(0.02 * SIZE);
    expect(dip).toBeLessThan(0.05 * SIZE);
    expect(Math.abs(reach('neutral', ['beat', 1], 'r'))).toBeGreaterThan(0.6);
  });

  it('beats tilt to alternate sides', () => {
    const s = setup();
    const tilts: number[] = [];
    for (let i = 0; i < 2; i++) {
      s.acting.cue('beat', 1);
      let far = 0;
      s.clock.advance(1500, () => {
        const r = last(s.headRec).r;
        if (Math.abs(r) > Math.abs(far)) far = r;
      });
      tilts.push(far);
    }
    expect(Math.sign(tilts[0]!)).toBe(-Math.sign(tilts[1]!));
  });

  it('he bounces more on his words when delighted', () => {
    expect(reach('delighted', ['beat', 1], 'y')).toBeGreaterThan(
      reach('neutral', ['beat', 1], 'y') * 1.3
    );
  });

  it('a nod dips, his turn lifts, and your turn leans him in', () => {
    expect(reach('neutral', ['nod'], 'y')).toBeGreaterThan(0.025 * SIZE);
    expect(reach('neutral', ['turnFerni'], 'y')).toBeLessThan(-0.025 * SIZE);
    expect(reach('neutral', ['turnUser'], 'r')).toBeLessThan(-1);
  });

  it('follows the chosen strength', () => {
    expect(reach('neutral', ['nod'], 'y', 1.4)).toBeGreaterThan(
      reach('neutral', ['nod'], 'y', 0.6) * 1.8
    );
  });

  it('does nothing while motion is not allowed', () => {
    const s = setup();
    s.block();
    s.acting.cue('nod');
    s.clock.advance(1000);
    expect(s.headRec.transforms.every((t) => !/translate\((?!0\.00px, 0\.00px)/.test(t))).toBe(
      true
    );
    expect(s.clock.pendingFrames).toBe(0);
  });
});

describe('initMoodActing', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<div id="coach"><div class="avatar-container"><svg class="avatar-eyes"></svg></div></div>';
  });
  afterEach(() => {
    disposeMoodActing();
    localStorage.clear();
  });

  it('switch off: does not start and an expression moves nothing', () => {
    const rec = stubAnimate(document.querySelector('.avatar-container')!);
    expect(initMoodActing()).toBe(false);
    moodActing.act('delighted');
    expect(rec.animate).not.toHaveBeenCalled();
  });

  it('switch on: starts on the avatar and acts on expressions', async () => {
    localStorage.setItem(MOTION_FLAG_KEYS.moodActing, 'on');
    const eyesRec = stubAnimate(document.querySelector('.avatar-eyes')!);
    stubAnimate(document.querySelector('.avatar-container')!);
    expect(initMoodActing()).toBe(true);
    moodActing.act('curious');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(eyesRec.animate).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ composite: 'add' })
    );
  });

  it('binds to a rebuilt avatar instead of the detached one', async () => {
    localStorage.setItem(MOTION_FLAG_KEYS.moodActing, 'on');
    stubAnimate(document.querySelector('.avatar-container')!);
    stubAnimate(document.querySelector('.avatar-eyes')!);
    expect(initMoodActing()).toBe(true);
    document.body.innerHTML =
      '<div id="coach"><div class="avatar-container"><svg class="avatar-eyes"></svg></div></div>';
    const freshEyes = stubAnimate(document.querySelector('.avatar-eyes')!);
    stubAnimate(document.querySelector('.avatar-container')!);
    expect(initMoodActing()).toBe(true);
    moodActing.act('curious');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(freshEyes.animate).toHaveBeenCalled();
  });

  it('hears the turn event: he lifts as his turn starts', async () => {
    localStorage.setItem(MOTION_FLAG_KEYS.moodActing, 'on');
    const head = stubAnimate(document.querySelector('.avatar-container')!);
    stubAnimate(document.querySelector('.avatar-eyes')!);
    document.querySelector('.avatar-container')!.getBoundingClientRect = () =>
      ({ height: SIZE, width: SIZE }) as DOMRect;
    expect(initMoodActing()).toBe(true);
    window.dispatchEvent(new CustomEvent('ferni:avatar-turn', { detail: { speaker: 'ferni' } }));
    let highest = 0;
    for (let i = 0; i < 12; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      highest = Math.min(highest, last(head).y);
    }
    expect(highest).toBeLessThan(-1);
  });

  it('loads and starts from the always-loaded hook only when the switch is on', async () => {
    const eyes = stubAnimate(document.querySelector('.avatar-eyes')!);
    stubAnimate(document.querySelector('.avatar-container')!);
    startMoodActing();
    await new Promise((resolve) => setTimeout(resolve, 100));
    moodActing.act('curious');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(eyes.animate).not.toHaveBeenCalled();

    localStorage.setItem(MOTION_FLAG_KEYS.moodActing, 'on');
    startMoodActing();
    await new Promise((resolve) => setTimeout(resolve, 100));
    moodActing.act('curious');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(eyes.animate).toHaveBeenCalled();
  });
});
