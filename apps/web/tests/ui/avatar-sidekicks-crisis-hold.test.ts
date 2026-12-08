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

import {
  SIDEKICK_YIELD_MS,
  dispose,
  initAvatarSidekicks,
  showSidekick,
} from '../../src/ui/avatar-sidekicks.ui.js';
import { holdCrisisFace, releaseCrisisFace } from '../../src/ui/face/crisis-face-hold.js';

const icons = (): Element[] => Array.from(document.querySelectorAll('.sidekick-icon'));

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
  initAvatarSidekicks();
});

afterEach(() => {
  releaseCrisisFace();
  dispose();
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
