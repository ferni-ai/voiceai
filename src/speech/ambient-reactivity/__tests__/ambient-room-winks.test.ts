/**
 * Ambient Room Winks Tests (PR Q2.4)
 *
 * Verifies all 5 ephemeral room cues (dog bark + pet name, rain, doorbell 25s
 * hold, kettle, caller yawn), single-turn expiry, fail-closed gating,
 * audience-scope guard on pet name, zero persistence, flag-off parity, and
 * zero-PII logging.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { AmbientRoomWinkBuffer, DOORBELL_HOLD_MS } from '../ambient-room-winks.js';
import {
  getEnvironmentTracker,
  peekEnvironmentTracker,
  resetEnvironmentTracker,
} from '../environment-tracker.js';

const YAWN_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1_000;

const BASELINE_GATE = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle' as const,
};

const ENV_ON = { AMBIENT_ROOM_WINKS: 'on' };
const ENV_OFF = { AMBIENT_ROOM_WINKS: 'off' };

describe('AmbientRoomWinkBuffer', () => {
  beforeEach(() => {
    loggedCalls.length = 0;
  });

  afterEach(() => {
    resetEnvironmentTracker('room-wink-session');
  });

  it('produces zero output and stores nothing when AMBIENT_ROOM_WINKS is off (default)', () => {
    const buf = new AmbientRoomWinkBuffer();
    expect(
      buf.recordCue({ kind: 'dog_bark', petName: 'Biscuit' }, { gate: BASELINE_GATE, env: {} })
    ).toBeNull();
    expect(buf.recordCue({ kind: 'doorbell' }, { gate: BASELINE_GATE, env: ENV_OFF })).toBeNull();
    expect(buf.consumeHint({ gate: BASELINE_GATE, env: ENV_ON })).toBeNull();
  });

  it('handles dog_bark with pet name on solo verified owner and drops pet name otherwise', () => {
    const buf = new AmbientRoomWinkBuffer();
    const soloGate = { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' };
    const withName = buf.recordCue(
      { kind: 'dog_bark', petName: 'Biscuit' },
      { gate: soloGate, env: ENV_ON, turn: 3, now: 1000 }
    );
    expect(withName?.kind).toBe('dog_bark');
    expect(withName?.promptLine).toContain('Biscuit');
    expect(withName?.isDoorbellHold).toBe(false);

    const consumed = buf.consumeHint({ gate: soloGate, env: ENV_ON, turn: 3, now: 2000 });
    expect(consumed?.promptLine).toContain('Biscuit');
    // Single-consume: second consume on same turn returns null
    expect(buf.consumeHint({ gate: soloGate, env: ENV_ON, turn: 3, now: 2100 })).toBeNull();

    // Non-solo audience scope omits the pet name (no cross-party leak)
    const guestRoom = buf.recordCue(
      { kind: 'dog_bark', petName: 'Biscuit' },
      {
        gate: { ...BASELINE_GATE, audienceScope: 'multi_speaker' },
        env: ENV_ON,
        turn: 4,
        now: 3000,
      }
    );
    expect(guestRoom?.promptLine).not.toContain('Biscuit');
    expect(guestRoom?.promptLine).toContain('dog bark');

    // Missing/undefined audience scope fails closed and omits pet name
    const unknownScope = buf.recordCue(
      { kind: 'dog_bark', petName: 'Biscuit' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 5, now: 4000 }
    );
    expect(unknownScope?.promptLine).not.toContain('Biscuit');
    expect(unknownScope?.promptLine).toContain('dog bark');
    expect(unknownScope?.promptLine).toContain('furry friend');
  });

  it('drops pet name on consumeHint when audienceScope downgrades after recordCue (TOCTOU)', () => {
    const buf = new AmbientRoomWinkBuffer();
    const soloGate = { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' };

    // Downgrade solo_verified_owner -> multi_speaker
    buf.recordCue(
      { kind: 'dog_bark', petName: 'Biscuit' },
      { gate: soloGate, env: ENV_ON, turn: 10, now: 10_000 }
    );
    const downgradedMulti = buf.consumeHint({
      gate: { ...BASELINE_GATE, audienceScope: 'multi_speaker' },
      env: ENV_ON,
      turn: 10,
      now: 10_500,
    });
    expect(downgradedMulti?.kind).toBe('dog_bark');
    expect(downgradedMulti?.promptLine).not.toContain('Biscuit');
    expect(downgradedMulti?.promptLine).toContain('furry friend');

    // Downgrade solo_verified_owner -> undefined
    buf.recordCue(
      { kind: 'dog_bark', petName: 'Biscuit' },
      { gate: soloGate, env: ENV_ON, turn: 11, now: 11_000 }
    );
    const downgradedUndefined = buf.consumeHint({
      gate: BASELINE_GATE,
      env: ENV_ON,
      turn: 11,
      now: 11_500,
    });
    expect(downgradedUndefined?.kind).toBe('dog_bark');
    expect(downgradedUndefined?.promptLine).not.toContain('Biscuit');
    expect(downgradedUndefined?.promptLine).toContain('furry friend');
  });

  it('handles steady_rain, doorbell (25s hold), and espresso_kettle cues', () => {
    const buf = new AmbientRoomWinkBuffer();

    const rain = buf.recordCue(
      { kind: 'steady_rain' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 1000 }
    );
    expect(rain?.kind).toBe('steady_rain');
    expect(rain?.promptLine).toContain('rain');
    expect(rain?.holdMs).toBe(0);

    const bell = buf.recordCue(
      { kind: 'doorbell' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 2, now: 2000 }
    );
    expect(bell?.kind).toBe('doorbell');
    expect(bell?.isDoorbellHold).toBe(true);
    expect(bell?.holdMs).toBe(DOORBELL_HOLD_MS);
    expect(DOORBELL_HOLD_MS).toBe(25_000);

    const kettle = buf.recordCue(
      { kind: 'espresso_kettle' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 3, now: 3000 }
    );
    expect(kettle?.kind).toBe('espresso_kettle');
    expect(kettle?.promptLine).toContain('kettle');
    expect(kettle?.isDoorbellHold).toBe(false);
  });

  it('gates caller_yawn to 05:00-09:00 or 22:00-02:00 local hour and enforces 7-day cap', () => {
    const buf = new AmbientRoomWinkBuffer();

    // Midday (14:00) is suppressed
    expect(
      buf.recordCue(
        { kind: 'caller_yawn', localHour: 14 },
        { gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 10_000 }
      )
    ).toBeNull();

    // Missing hour fails closed
    expect(
      buf.recordCue(
        { kind: 'caller_yawn' },
        { gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 10_000 }
      )
    ).toBeNull();

    // 23:00 succeeds
    const lateYawn = buf.recordCue(
      { kind: 'caller_yawn', localHour: 23 },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 2, now: 20_000 }
    );
    expect(lateYawn?.kind).toBe('caller_yawn');
    expect(lateYawn?.promptLine).toContain('yawn');

    // Second yawn 3 days later is suppressed by 7-day cooldown
    expect(
      buf.recordCue(
        { kind: 'caller_yawn', localHour: 6 },
        { gate: BASELINE_GATE, env: ENV_ON, turn: 3, now: 20_000 + 3 * 86_400_000 }
      )
    ).toBeNull();

    // After 7 days, morning yawn (06:30) is allowed again
    const morningYawn = buf.recordCue(
      { kind: 'caller_yawn', localHour: 6.5 },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 4, now: 20_000 + YAWN_COOLDOWN_MS + 1 }
    );
    expect(morningYawn?.kind).toBe('caller_yawn');
  });

  it('expires pending hints after a single turn (turn T+1 or advanceTurn) or TTL', () => {
    const buf = new AmbientRoomWinkBuffer();
    buf.recordCue(
      { kind: 'steady_rain' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 5, now: 1000 }
    );

    // Consuming on turn 6 (T+1) expires it immediately
    expect(buf.consumeHint({ gate: BASELINE_GATE, env: ENV_ON, turn: 6, now: 2000 })).toBeNull();

    // Explicit advanceTurn also clears
    buf.recordCue(
      { kind: 'espresso_kettle' },
      { gate: BASELINE_GATE, env: ENV_ON, turn: 7, now: 3000 }
    );
    buf.advanceTurn(8);
    expect(buf.consumeHint({ gate: BASELINE_GATE, env: ENV_ON, turn: 8, now: 3500 })).toBeNull();

    // Stale (> 30s) expires even on same turn
    buf.recordCue({ kind: 'dog_bark' }, { gate: BASELINE_GATE, env: ENV_ON, turn: 8, now: 10_000 });
    expect(buf.consumeHint({ gate: BASELINE_GATE, env: ENV_ON, turn: 8, now: 45_000 })).toBeNull();
  });

  it('fails closed on missing, watch/elevated/acute, suppressed, heavy, or quiet gate', () => {
    const buf = new AmbientRoomWinkBuffer();
    const blockedGates = [
      null,
      undefined,
      { ...BASELINE_GATE, state: 'watch' },
      { ...BASELINE_GATE, state: 'elevated' },
      { ...BASELINE_GATE, state: 'acute' },
      { ...BASELINE_GATE, state: 'post_crisis_deescalation' },
      { ...BASELINE_GATE, suppressPlayfulSounds: true },
      { ...BASELINE_GATE, suppressCelebrations: true },
      { ...BASELINE_GATE, heavyCallSticky: true },
      { ...BASELINE_GATE, sessionPlayfulness: 'quiet' as const },
    ];

    for (const gate of blockedGates) {
      expect(buf.recordCue({ kind: 'dog_bark' }, { gate, env: ENV_ON, now: 1000 })).toBeNull();
    }

    // Also clears an already-buffered hint when a turn shifts to blocked state
    buf.recordCue({ kind: 'doorbell' }, { gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 1000 });
    expect(
      buf.consumeHint({
        gate: { ...BASELINE_GATE, state: 'watch' },
        env: ENV_ON,
        turn: 1,
        now: 1500,
      })
    ).toBeNull();
    // Subsequent baseline turn sees nothing because the watch turn cleared the buffer
    expect(buf.consumeHint({ gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 1600 })).toBeNull();
  });

  it('never persists room cues into tracker state or logs caller PII / pet names', () => {
    expect(peekEnvironmentTracker('room-wink-session')).toBeUndefined();
    const tracker = getEnvironmentTracker('room-wink-session');
    expect(peekEnvironmentTracker('room-wink-session')).toBe(tracker);

    const hint = tracker.recordRoomCue(
      { kind: 'dog_bark', petName: 'SirBarkalotSecretName' },
      {
        gate: { ...BASELINE_GATE, audienceScope: 'solo_verified_owner' },
        env: ENV_ON,
        turn: 1,
        now: 5000,
      }
    );
    expect(hint?.promptLine).toContain('SirBarkalotSecretName');

    // Tracker serialized state contains zero room cues or pet names
    const serializedState = JSON.stringify(tracker.getState());
    expect(serializedState).not.toContain('SirBarkalotSecretName');
    expect(serializedState).not.toContain('dog_bark');

    tracker.consumeRoomHint({ gate: BASELINE_GATE, env: ENV_ON, turn: 1, now: 5500 });

    // Structured logger captured cue lifecycle events with ZERO pet names or PII
    const payloads = loggedCalls.map((c) => JSON.stringify(c.args));
    expect(payloads.some((p) => p.includes('AMBIENT_ROOM_WINK_QUEUED'))).toBe(true);
    expect(payloads.some((p) => p.includes('AMBIENT_ROOM_WINK_CONSUMED'))).toBe(true);
    expect(payloads.join(' ')).not.toContain('SirBarkalotSecretName');
  });
});
