/**
 * No sidekick while the crisis face is held.
 *
 * Every playful affect asks the crisis hold first; the sidekicks did not, so a
 * music note or dice could pop up beside Ferni while his face held space for
 * someone in crisis. These drive the real module and the real hold; only GSAP
 * is stubbed, so the yield is timed by the module's own timer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createChainableMock = () => {
  const mock: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of ['to', 'fromTo', 'set', 'kill', 'eventCallback', 'add', 'call']) {
    mock[method] = vi.fn().mockImplementation(() => mock);
  }
  mock.duration = vi.fn(() => 0); // an acted prop reads its timeline's length
  return mock;
};

vi.mock('../../src/utils/gsap-setup.js', () => ({
  gsap: {
    timeline: vi.fn(() => createChainableMock()),
    set: vi.fn(),
    to: vi.fn(() => createChainableMock()),
    fromTo: vi.fn(() => createChainableMock()),
    killTweensOf: vi.fn(),
  },
}));

/** How many hold-start listeners ran: the real hold, counted on the way through. */
const holdStart = vi.hoisted(() => ({ runs: 0 }));
vi.mock('../../src/ui/face/crisis-face-hold.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ui/face/crisis-face-hold.js')>();
  return {
    ...real,
    onCrisisHoldStart: (listener: () => void) =>
      real.onCrisisHoldStart(() => {
        holdStart.runs += 1;
        listener();
      }),
  };
});

import { MOTION_FLAG_KEYS } from '../../src/config/motion-flags.js';
import {
  SIDEKICK_YIELD_MS,
  dispose,
  initAvatarSidekicks,
  showSidekick,
} from '../../src/ui/avatar-sidekicks.ui.js';
import { AVATAR_GLANCE_EVENT } from '../../src/ui/avatar-motion/gaze.js';
import { holdCrisisFace, releaseCrisisFace } from '../../src/ui/face/crisis-face-hold.js';
import { gsap } from '../../src/utils/gsap-setup.js';

const icons = (): Element[] => Array.from(document.querySelectorAll('.sidekick-icon'));
const props = (): Element[] => Array.from(document.querySelectorAll('.sidekick-prop'));

/** The timeline of the sidekick mounted last (GSAP is stubbed, so it never ends by itself). */
const lastTimeline = (): ReturnType<typeof createChainableMock> => {
  const made = vi.mocked(gsap.timeline).mock.results.at(-1);
  if (made?.type !== 'return') throw new Error('no sidekick timeline was made');
  return made.value as unknown as ReturnType<typeof createChainableMock>;
};

const actOn = (): void => {
  localStorage.setItem(MOTION_FLAG_KEYS.sidekickActing, 'on');
};

let glances = 0;
const onGlance = (): void => {
  glances += 1;
};

const playMusic = (): void => {
  document.dispatchEvent(
    new CustomEvent('ferni:music-state', { detail: { state: 'playing', isAmbient: true } })
  );
};

beforeEach(() => {
  vi.useFakeTimers();
  const coach = document.createElement('div');
  coach.id = 'coach';
  const avatar = document.createElement('div');
  avatar.className = 'avatar-container';
  coach.appendChild(avatar);
  document.body.appendChild(coach);
  glances = 0;
  window.addEventListener(AVATAR_GLANCE_EVENT, onGlance);
  initAvatarSidekicks();
});

afterEach(() => {
  releaseCrisisFace();
  dispose();
  window.removeEventListener(AVATAR_GLANCE_EVENT, onGlance);
  localStorage.removeItem(MOTION_FLAG_KEYS.sidekickActing);
  document.body.innerHTML = '';
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('sidekicks and the crisis hold', () => {
  it('shows a sidekick when no crisis is held', () => {
    playMusic();
    expect(icons()).toHaveLength(1);
  });

  it('shows none while the hold is on, from a cue or a direct call', () => {
    holdCrisisFace();
    playMusic();
    document.dispatchEvent(new CustomEvent('ferni:memory-callback'));
    showSidekick({ icon: 'gamepad' });
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(icons()).toHaveLength(0);
  });

  it('fades the one on screen and drops the one waiting when a hold starts', () => {
    playMusic();
    showSidekick({ icon: 'dice' }); // waits behind the music note
    expect(icons()).toHaveLength(1);
    holdCrisisFace();
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(icons()).toHaveLength(0);
  });

  it('shows sidekicks again on the next call, once the hold is released', () => {
    holdCrisisFace();
    releaseCrisisFace();
    playMusic();
    expect(icons()).toHaveLength(1);
  });
});

describe('what the hold stops, one show at a time', () => {
  it('a lone show while held mounts nothing, from a direct call or a cue', () => {
    holdCrisisFace();
    showSidekick({ icon: 'gamepad' }); // nothing on screen to yield behind
    expect(icons()).toHaveLength(0);
    playMusic();
    expect(icons()).toHaveLength(0);
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(icons()).toHaveLength(0);
  });

  it('a sidekick on screen stops acting the moment a hold starts, then fades away', () => {
    playMusic(); // alone: nothing waits behind it to make it yield
    const [icon] = icons();
    const timeline = lastTimeline();
    expect(timeline.kill).not.toHaveBeenCalled();
    holdCrisisFace();
    expect(timeline.kill).toHaveBeenCalled();
    expect(gsap.to).toHaveBeenCalledWith(icon, expect.objectContaining({ opacity: 0 }));
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(icons()).toHaveLength(0);
  });

  it('dispose stops listening for the hold: a later hold reaches no disposed sidekicks', () => {
    holdStart.runs = 0;
    holdCrisisFace();
    expect(holdStart.runs).toBe(1);
    releaseCrisisFace();
    dispose();
    holdStart.runs = 0;
    holdCrisisFace();
    expect(holdStart.runs).toBe(0);
  });
});

describe('acted props (sidekickActing on) and the crisis hold', () => {
  it('plays an acted prop when no crisis is held', () => {
    actOn();
    playMusic();
    expect(props()).toHaveLength(1);
    expect(glances).toBe(1);
  });

  it('acts nothing while held: no prop and no glance, from a cue or a direct call', () => {
    actOn();
    holdCrisisFace();
    playMusic();
    showSidekick({ icon: 'dice' });
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(props()).toHaveLength(0);
    expect(glances).toBe(0);
  });

  it('a show refused while held takes no prop turn: the next call still gets its prop', () => {
    actOn();
    holdCrisisFace();
    playMusic();
    expect(props()).toHaveLength(0);
    releaseCrisisFace();
    playMusic(); // inside the 20 s gap a taken turn would have started
    expect(props()).toHaveLength(1);
  });

  it('an acted prop on screen stops the moment a hold starts, then fades away', () => {
    actOn();
    playMusic();
    const [prop] = props();
    const timeline = lastTimeline();
    expect(timeline.kill).not.toHaveBeenCalled();
    holdCrisisFace();
    expect(timeline.kill).toHaveBeenCalled();
    expect(gsap.to).toHaveBeenCalledWith(prop, expect.objectContaining({ opacity: 0 }));
    vi.advanceTimersByTime(SIDEKICK_YIELD_MS * 2);
    expect(props()).toHaveLength(0);
  });
});
