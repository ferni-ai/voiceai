/**
 * AdaptiveTimingCalculator from its own module gives the same values as the coordinator
 * gives for the same scripted call (adaptive-timing-trace.test.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdaptiveTimingCalculator } from '../adaptive-timing-calculator.js';
import type { AdaptiveTiming } from '../index.js';

describe('AdaptiveTimingCalculator imported from its own module', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the same timing and echo windows as the coordinator for the same call', () => {
    const timing = new AdaptiveTimingCalculator();
    timing.recordSpeech(1000, 'I found three places near you');
    vi.advanceTimersByTime(1600);
    timing.recordSpeech(1200, 'The first one opens at nine');
    timing.recordEchoDetection(900);

    const expected: AdaptiveTiming = {
      avgSpeechDurationMs: 1100,
      avgEchoDelayMs: 900,
      postSpeechCooldownMs: 1350,
      naturalPacingGapMs: 400,
      sampleCount: 2,
    };
    expect(timing.getTiming()).toEqual(expected);
    expect(timing.getEchoWindowForUtterance(4000)).toBe(1950);
    expect(timing.getEchoWindowForUtterance(4000, 'the first one opens at nine')).toBe(1950);
    expect(timing.getEchoWindowForUtterance(4000, 'could you check the news')).toBe(300);
  });
});
