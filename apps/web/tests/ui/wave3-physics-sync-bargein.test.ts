import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardPress } from '../../src/systems/micro-interactions.js';
import { animateSpring, getPresetPhysics } from '../../src/systems/physics.js';
import { haptics } from '../../src/utils/haptics.js';
import {
  createTurnDriver,
  TURN_SETTLE_MS,
  type AvatarTargets,
} from '../../src/ui/avatar-motion/turn-driver.js';

describe('Wave 3 physics stability, haptics, and 0 ms barge-in guarantees', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('animateSpring stays finite on stiff tooltip preset across dropped 64 ms frames', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

    const values: number[] = [];
    const cancel = animateSpring(0, 1, getPresetPhysics('tooltip').spring, (v) => values.push(v));

    for (let i = 0; i < 12 && rafQueue.length > 0; i++) {
      now += 64; // worst-case dropped frame
      const cb = rafQueue.shift()!;
      cb(now);
    }
    cancel();

    expect(values.length).toBeGreaterThan(0);
    expect(values.every((v) => Number.isFinite(v) && Math.abs(v) < 5)).toBe(true);
  });

  it('cardPress shrinks gently instead of exploding on low intensity', () => {
    const el = document.createElement('div');
    cardPress(el, { intensity: 0.5, haptic: false });
    expect(el.style.transform).toBe('scale(0.9900)');
    cardPress(el, { intensity: 0, haptic: false });
    expect(el.style.transform).toBe('scale(0.9960)');
  });

  it('ferni.acknowledgment haptic emits non-zero vibration pulses', () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    // Trigger acknowledgment pattern via public API if supported, or inspect patternToVibration
    const seq = (
      haptics as unknown as {
        patternToVibration: (p: { duration: number; gap: number; intensity: number }) => number[];
      }
    ).patternToVibration({
      duration: 40,
      gap: 40,
      intensity: 0.4,
    });
    expect(seq[0]).toBeGreaterThanOrEqual(10);
    expect(seq[2]).toBeGreaterThanOrEqual(10);
  });

  it('turn driver switches to caller with 0 ms delay on barge-in over Ferni', () => {
    const targets: AvatarTargets = {
      setAudioState: vi.fn(),
      setSpeaking: vi.fn(),
      setListening: vi.fn(),
      setEyes: vi.fn(),
      showThinking: vi.fn(),
      hideThinking: vi.fn(),
      setWaveSpeaking: vi.fn(),
      setWaveListening: vi.fn(),
    };
    const driver = createTurnDriver(targets, TURN_SETTLE_MS);
    driver.update({
      agentState: 'speaking',
      userSpeaking: false,
      userLevel: 0,
      canInterrupt: true,
    });
    expect(driver.shown()).toBe('ferni');

    // Caller speaks while LiveKit agentState is still 'speaking' -> immediate 0ms barge-in!
    driver.update({
      agentState: 'speaking',
      userSpeaking: true,
      userLevel: 0.6,
      canInterrupt: true,
    });
    expect(driver.shown()).toBe('user');
    expect(targets.setListening).toHaveBeenLastCalledWith(true);
  });
});
