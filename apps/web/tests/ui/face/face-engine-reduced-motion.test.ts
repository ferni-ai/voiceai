/**
 * The face engine's own blink stops under prefers-reduced-motion, like the
 * natural blink (issue #5568). A new face still shows, instantly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { resetFaceEngine, setFace } from '../../../src/ui/face/face-engine.js';

interface AnimateCall {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}
let calls: AnimateCall[] = [];

function setReducedMotion(reduce: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
  })) as unknown as typeof window.matchMedia;
}

const blinks = (): AnimateCall[] =>
  calls.filter((c) => c.keyframes.some((k) => k.transform === 'translateY(100%)'));

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  document.body.innerHTML = '<div id="coachAvatar"></div>';
  Element.prototype.animate = function animate(
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ): Animation {
    calls.push({
      keyframes: Array.isArray(keyframes) ? keyframes : [],
      options: typeof options === 'object' ? options : {},
    });
    return {
      playState: 'finished',
      finished: new Promise<Animation>(() => undefined),
      cancel: vi.fn(),
      commitStyles: vi.fn(),
    } as unknown as Animation;
  };
});

afterEach(() => {
  resetFaceEngine();
  vi.useRealTimers();
});

describe('face engine under reduced motion', () => {
  it('blinks every few seconds with full motion', () => {
    setReducedMotion(false);
    expect(setFace('warm')).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(blinks().length).toBeGreaterThan(1);
  });

  it('never blinks under reduced motion, and shows the face instantly', () => {
    setReducedMotion(true);
    expect(setFace('warm')).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(blinks()).toEqual([]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.options.duration === 0)).toBe(true);
  });
});
