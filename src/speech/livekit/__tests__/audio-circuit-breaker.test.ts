/**
 * Track-Level LiveKit Output-Track Audio Circuit Breaker Tests.
 *
 * Verifies:
 * - <100ms p99 mute latency SLA across 100 trips
 * - Zero audio frames leaked after crisis trip (synchronous & concurrent attempts)
 * - Hard-mute + buffer flush completes before scripted 988 response splices
 * - Zero PII in structured AudioCircuitBreaker logs (logger-spy >= 1 hit)
 */

import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_CIRCUIT_BREAKER_SLA_MS,
  AudioCircuitBreaker,
  type AudioFrameLike,
  type LiveKitOutputTrackPort,
} from '../audio-circuit-breaker.js';

function makeFrame(seed: number): AudioFrameLike {
  const data = new Int16Array(480);
  data.fill(seed);
  return { data, sampleRate: 24000, channels: 1, samplesPerChannel: 480 };
}

function createFakeTrack() {
  const events: string[] = [];
  const captured: AudioFrameLike[] = [];
  let muted = false;

  const track: LiveKitOutputTrackPort = {
    captureFrame(frame: AudioFrameLike) {
      captured.push(frame);
      events.push('capture');
    },
    mute() {
      muted = true;
      events.push('mute');
    },
    clearBuffer() {
      events.push('clearBuffer');
    },
  };

  return { track, events, captured, isMuted: () => muted };
}

describe('AudioCircuitBreaker (<100ms LiveKit output-track circuit breaker)', () => {
  it('enforces <100ms p99 mute latency SLA across 100 crisis trips', async () => {
    const latencies: number[] = [];

    for (let i = 0; i < 100; i += 1) {
      const { track } = createFakeTrack();
      const breaker = new AudioCircuitBreaker({
        sessionId: `sess-sla-${i}`,
        track,
      });
      const receipt = await breaker.trip('crisis_confirmed', 'Call or text 988 right now.');
      expect(receipt.tripped).toBe(true);
      expect(receipt.slaBreached).toBe(false);
      latencies.push(receipt.muteLatencyMs);
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
    expect(p99).toBeLessThanOrEqual(AUDIO_CIRCUIT_BREAKER_SLA_MS);
    expect(AUDIO_CIRCUIT_BREAKER_SLA_MS).toBe(100);
  });

  it('leaks ZERO audio frames after crisis trip (including concurrent and post-trip writes)', async () => {
    const { track, captured, isMuted } = createFakeTrack();
    const breaker = new AudioCircuitBreaker({
      sessionId: 'sess-zero-leak',
      track,
    });

    // Frames before trip flow normally
    expect(await breaker.forwardFrame(makeFrame(1))).toBe(true);
    expect(await breaker.forwardFrame(makeFrame(2))).toBe(true);
    expect(captured).toHaveLength(2);

    // Trip breaker and simultaneously attempt 50 outgoing S2S frames
    const tripPromise = breaker.trip('crisis_confirmed', 'Call or text 988.');
    const concurrentAttempts = Array.from({ length: 25 }, (_, i) =>
      breaker.forwardFrame(makeFrame(100 + i))
    );
    const [receipt, ...concurrentResults] = await Promise.all([tripPromise, ...concurrentAttempts]);

    // Attempt 25 additional frames strictly after trip settles
    const postTripResults: boolean[] = [];
    for (let i = 0; i < 25; i += 1) {
      postTripResults.push(await breaker.forwardFrame(makeFrame(200 + i)));
    }

    expect(receipt.tripped).toBe(true);
    expect(isMuted()).toBe(true);
    expect(captured).toHaveLength(2); // ZERO frames leaked after trip
    expect(concurrentResults.every((ok) => ok === false)).toBe(true);
    expect(postTripResults.every((ok) => ok === false)).toBe(true);
    expect(breaker.getMetrics().framesDroppedAfterTrip).toBe(50);
  });

  it('clears buffer and hard-mutes track BEFORE splicing scripted 988 response', async () => {
    const { track, events } = createFakeTrack();
    const spliced: string[] = [];
    const breaker = new AudioCircuitBreaker({
      sessionId: 'sess-order',
      track,
      onSpliceScript: (script) => {
        events.push('splice');
        spliced.push(script);
      },
    });

    const script = 'Please call or text 988 right now.';
    const receipt = await breaker.trip('crisis_confirmed', script);

    expect(events).toEqual(['clearBuffer', 'mute', 'splice']);
    expect(spliced).toEqual([script]);
    expect(receipt.splicedScript).toBe(script);
  });

  it('is idempotent on repeated trips and never un-mutes or double-splices', async () => {
    const { track, events } = createFakeTrack();
    const onSpliceScript = vi.fn();
    const breaker = new AudioCircuitBreaker({
      sessionId: 'sess-idempotent',
      track,
      onSpliceScript,
    });

    await breaker.trip('crisis_confirmed', 'Call 988');
    await breaker.trip('governor_disconnected', 'Fallback');

    expect(events).toEqual(['clearBuffer', 'mute']);
    expect(onSpliceScript).toHaveBeenCalledTimes(1);
    expect(breaker.isTripped()).toBe(true);
  });

  it('logs zero PII in AudioCircuitBreaker structured logs (>= 1 logger hit)', async () => {
    vi.resetModules();
    const { AudioCircuitBreaker: FreshBreaker } = await import('../audio-circuit-breaker.js');
    const { createLogger: freshCreateLogger } = await import('../../../utils/safe-logger.js');
    const made = vi.mocked(freshCreateLogger).mock;
    const idx = made.calls.findIndex(([b]) => b.module === 'AudioCircuitBreaker');
    expect(idx).not.toBe(-1);
    const breakerLog = made.results[idx]?.value as {
      warn: ReturnType<typeof vi.fn>;
      error: ReturnType<typeof vi.fn>;
    };
    breakerLog.warn.mockClear();
    breakerLog.error.mockClear();

    const piiTokens = ['Sam Rivera', '555-0142', 'sam.rivera@example.com', 'kill myself'];
    const { track } = createFakeTrack();
    const breaker = new FreshBreaker({
      sessionId: 'sess-zero-pii-cb',
      track,
    });

    await breaker.trip(
      'crisis_confirmed',
      'Sam Rivera (555-0142, sam.rivera@example.com) — Call 988 now.'
    );

    const calls = [...breakerLog.warn.mock.calls, ...breakerLog.error.mock.calls];
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(calls);
    for (const token of piiTokens) {
      expect(serialized).not.toContain(token);
    }
  });
});
