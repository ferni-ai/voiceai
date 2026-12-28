import { beforeEach, describe, expect, it, vi } from 'vitest';

const loggedCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (...args: unknown[]) => {
      loggedCalls.push({ level, args });
    };
  const make = () => ({
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    trace: record('trace'),
    fatal: record('fatal'),
    child: () => make(),
  });
  return {
    ...actual,
    createLogger: () => make(),
    getLogger: () => make(),
    safeLog: () => make(),
  };
});

import { DoorbellHoldController, endpointingDelays } from '../turn-patience.js';
import { DOORBELL_HOLD_MS } from '../../../speech/ambient-reactivity/index.js';

const BASELINE_GATE = {
  state: 'none' as const,
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle' as const,
};

describe('endpointingDelays', () => {
  beforeEach(() => {
    loggedCalls.length = 0;
  });

  it('waits through thinking pauses by default (was 150/450 ms, which cut callers off)', () => {
    const { minEndpointingDelay, maxEndpointingDelay } = endpointingDelays({});
    expect(minEndpointingDelay).toBe(300);
    expect(minEndpointingDelay).toBeLessThan(700); // longer gaps read as hesitation
    expect(maxEndpointingDelay).toBe(2500);
    expect(maxEndpointingDelay).toBeGreaterThanOrEqual(1500); // longer than a typical thinking pause
  });

  it('takes env overrides for tuning by ear', () => {
    expect(
      endpointingDelays({ CASCADE_MIN_ENDPOINTING_MS: '350', CASCADE_MAX_ENDPOINTING_MS: '1800' })
    ).toEqual({
      minEndpointingDelay: 350,
      maxEndpointingDelay: 1800,
    });
  });

  it('clamps nonsense and keeps max >= min', () => {
    expect(
      endpointingDelays({ CASCADE_MIN_ENDPOINTING_MS: '5', CASCADE_MAX_ENDPOINTING_MS: 'later' })
    ).toEqual({
      minEndpointingDelay: 100,
      maxEndpointingDelay: 2500,
    });
    expect(
      endpointingDelays({ CASCADE_MIN_ENDPOINTING_MS: '1500', CASCADE_MAX_ENDPOINTING_MS: '400' })
    ).toEqual({
      minEndpointingDelay: 1500,
      maxEndpointingDelay: 1500,
    });
  });

  it('preserves exact flag-off parity even when a DoorbellHoldController is passed', () => {
    const hold = new DoorbellHoldController();
    expect(hold.activate({ gate: BASELINE_GATE, env: {}, now: 1000 })).toEqual({
      active: false,
      holdMs: 0,
      remainingMs: 0,
      reason: 'disabled',
    });
    expect(
      endpointingDelays(
        { AMBIENT_ROOM_WINKS: 'off' },
        { controller: hold, gate: BASELINE_GATE, now: 1500 }
      )
    ).toEqual(endpointingDelays({}));
  });

  it('extends endpointing up to 25s on doorbell, cancels on caller speech, and preempts on gate block', () => {
    const hold = new DoorbellHoldController();
    const envOn = { AMBIENT_ROOM_WINKS: 'on' };

    expect(hold.activate({ gate: BASELINE_GATE, env: envOn, now: 10_000 }).active).toBe(true);
    expect(
      endpointingDelays(envOn, { controller: hold, gate: BASELINE_GATE, now: 10_000 })
    ).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: DOORBELL_HOLD_MS,
    });

    // At +10s, 15s remains
    expect(
      endpointingDelays(envOn, { controller: hold, gate: BASELINE_GATE, now: 20_000 })
    ).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 15_000,
    });

    // Caller speaks at +14s -> cancels hold immediately
    expect(hold.onCallerSpeech(24_000)).toBe(true);
    expect(
      endpointingDelays(envOn, { controller: hold, gate: BASELINE_GATE, now: 24_000 })
    ).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 2500,
    });

    // Re-arm and verify expiry after 25s
    expect(hold.activate({ gate: BASELINE_GATE, env: envOn, now: 50_000 }).active).toBe(true);
    expect(
      endpointingDelays(envOn, { controller: hold, gate: BASELINE_GATE, now: 75_001 })
    ).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 2500,
    });

    // Re-arm and verify watch/crisis/heavy/quiet gate preempts immediately
    expect(hold.activate({ gate: BASELINE_GATE, env: envOn, now: 80_000 }).active).toBe(true);
    expect(
      endpointingDelays(envOn, {
        controller: hold,
        gate: { ...BASELINE_GATE, state: 'watch' },
        now: 81_000,
      })
    ).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 2500,
    });
    expect(hold.getStatus(81_500, BASELINE_GATE, envOn).active).toBe(false);

    // Structured logger captured lifecycle events with ZERO PII
    const payloads = loggedCalls.map((c) => JSON.stringify(c.args));
    expect(payloads.some((p) => p.includes('DOORBELL_HOLD_ACTIVATED'))).toBe(true);
    expect(payloads.some((p) => p.includes('DOORBELL_HOLD_CANCELLED_BY_SPEECH'))).toBe(true);
    expect(payloads.some((p) => p.includes('DOORBELL_HOLD_PREEMPTED'))).toBe(true);
  });
});
