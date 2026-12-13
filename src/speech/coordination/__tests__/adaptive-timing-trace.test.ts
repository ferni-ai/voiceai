/**
 * The coordinator's adaptive timing, pinned to exact values for one scripted call, so a
 * move or refactor of the timing code can be checked against main: these rows pass on
 * main and must still pass after it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechCoordinator } from '../speech-coordinator.js';

describe('adaptive timing through the coordinator: exact values for one scripted call', () => {
  let coordinator: SpeechCoordinator;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    coordinator = new SpeechCoordinator();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the defaults', () => {
    expect(coordinator.getAdaptiveTiming()).toEqual({
      avgSpeechDurationMs: 2000,
      avgEchoDelayMs: 500,
      postSpeechCooldownMs: 750,
      naturalPacingGapMs: 150,
      sampleCount: 0,
    });
  });

  it('learns duration, pacing and echo delay from the lines it played', () => {
    coordinator.onSpeechEnded(false, 1000, 'I found three places near you');
    vi.advanceTimersByTime(1600);
    coordinator.onSpeechEnded(false, 1200, 'The first one opens at nine');
    expect(coordinator.getAdaptiveTiming()).toEqual({
      avgSpeechDurationMs: 1100,
      avgEchoDelayMs: 500,
      postSpeechCooldownMs: 750,
      naturalPacingGapMs: 400,
      sampleCount: 2,
    });

    coordinator.recordEchoDetection(900);
    expect(coordinator.getAdaptiveTiming()).toMatchObject({
      avgEchoDelayMs: 900,
      postSpeechCooldownMs: 1350,
    });
  });

  it('sizes the echo window from that learning, and trusts a fresh request', () => {
    coordinator.onSpeechEnded(false, 1000, 'I found three places near you');
    vi.advanceTimersByTime(1600);
    coordinator.onSpeechEnded(false, 1200, 'The first one opens at nine');
    coordinator.recordEchoDetection(900);

    expect(coordinator.getEchoWindow(4000)).toBe(1950);
    expect(coordinator.getEchoWindow()).toBe(1515);
    // Its own words coming back: an echo, so the learned window applies.
    expect(coordinator.getEchoWindow(4000, 'the first one opens at nine')).toBe(1950);
    // A new request from the caller: the 300 ms minimum.
    expect(coordinator.getEchoWindow(4000, 'could you check the news')).toBe(300);
  });
});
