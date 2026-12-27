import { describe, expect, it } from 'vitest';

import { focusedPersonaForYaw, seatAzimuthForPersona } from '../spatial-roundtable-audio.js';
import { createSpatialYawSessionBridge } from '../spatial-yaw-bridge.js';

const ON_ENV = { SPATIAL_ROUNDTABLE_AUDIO: 'on' };
const OFF_ENV = { SPATIAL_ROUNDTABLE_AUDIO: 'off' };
const encode = (obj: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(obj));

function makeSineMono(samples: number, freqHz = 440, sampleRate = 16_000): Int16Array {
  const mono = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    mono[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 14_000);
  }
  return mono;
}

function channelRms(stereo: Int16Array): { left: number; right: number } {
  let sumL = 0;
  let sumR = 0;
  const frames = stereo.length / 2;
  for (let i = 0; i < frames; i++) {
    const l = (stereo[i * 2] ?? 0) / 32768;
    const r = (stereo[i * 2 + 1] ?? 0) / 32768;
    sumL += l * l;
    sumR += r * r;
  }
  return { left: Math.sqrt(sumL / frames), right: Math.sqrt(sumR / frames) };
}

describe('Spatial roundtable canonical persona seats', () => {
  it('maps canonical Ferni persona IDs alongside legacy aliases to distinct azimuth seats', () => {
    expect(seatAzimuthForPersona('ferni')).toBe(0);
    expect(seatAzimuthForPersona('peter-john')).toBe(-26);
    expect(seatAzimuthForPersona('alex-chen')).toBe(-42);
    expect(seatAzimuthForPersona('jordan-taylor')).toBe(42);
    expect(seatAzimuthForPersona('maya-santos')).toBe(26);
    expect(seatAzimuthForPersona('maya-habits')).toBe(26);
    expect(seatAzimuthForPersona('nayan-patel')).toBe(14);
    expect(seatAzimuthForPersona('nayan-sharma')).toBe(14);

    const roster = [
      'ferni',
      'peter-john',
      'maya-santos',
      'nayan-patel',
      'alex-chen',
      'jordan-taylor',
    ];
    expect(focusedPersonaForYaw(25, roster)).toBe('maya-santos');
    expect(focusedPersonaForYaw(14, roster)).toBe('nayan-patel');
    expect(focusedPersonaForYaw(-40, roster)).toBe('alex-chen');
  });
});

describe('createSpatialYawSessionBridge', () => {
  it('defaults to zero-overhead no-op when SPATIAL_ROUNDTABLE_AUDIO is off', () => {
    const bridge = createSpatialYawSessionBridge({
      activePersonas: ['ferni', 'maya-santos'],
      env: OFF_ENV,
    });
    const mono = makeSineMono(160);
    expect(bridge.ingestPacket(encode({ type: 'head_yaw', yawDeg: 26, ts: 100 }), 100)).toBeNull();
    expect(bridge.getFocusedPersona(['ferni', 'maya-santos'])).toBeNull();
    expect(bridge.resolveSeatAudio(mono, 'maya-santos')).toBe(mono);
    expect(bridge.getState()).toEqual({ headYawDeg: 0, focusedPersonaId: null });
  });

  it('validates, clamps [-90, 90], and rejects malformed, non-finite, or oversized packets', () => {
    const bridge = createSpatialYawSessionBridge({
      activePersonas: ['ferni', 'jordan-taylor'],
      emaAlpha: 1,
      minIntervalMs: 0,
      env: ON_ENV,
    });

    expect(bridge.ingestPacket(new Uint8Array(0), 100)).toBeNull();
    expect(bridge.ingestPacket(new Uint8Array(1025).fill(65), 100)).toBeNull();
    expect(bridge.ingestPacket(new TextEncoder().encode('{bad json'), 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'other', yawDeg: 20 }, 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: Number.NaN }, 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: Infinity }, 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: '25' }, 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 25, ts: -5 }, 100)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 25, ts: Infinity }, 100)).toBeNull();

    const clampedHigh = bridge.ingestPacket(
      encode({ type: 'head_yaw', yawDeg: 145, ts: 1000 }),
      100
    );
    expect(clampedHigh?.headYawDeg).toBe(90);

    const clampedLow = bridge.ingestPacket(
      encode({ type: 'head_yaw', yawDeg: -160, ts: 1100 }),
      200
    );
    expect(clampedLow?.headYawDeg).toBe(-90);

    const legacyPose = bridge.ingestPacket(
      encode({ type: 'spatial_pose', headYawDeg: 40, personas: ['ferni', 'jordan-taylor'] }),
      300
    );
    expect(legacyPose).toEqual({ headYawDeg: 40, focusedPersonaId: 'jordan-taylor' });
  });

  it('rate-limits rapid packet bursts and smooths jitter with EMA alpha = 0.35', () => {
    const bridge = createSpatialYawSessionBridge({
      activePersonas: ['ferni', 'maya-santos'],
      minIntervalMs: 50,
      emaAlpha: 0.35,
      env: ON_ENV,
    });

    const first = bridge.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 1000);
    expect(first?.headYawDeg).toBeCloseTo(9.1, 4);

    // Dropped within 50 ms rate-limit window
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 1020)).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 1049)).toBeNull();

    // Accepted at >= 50 ms
    const second = bridge.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 1050);
    expect(second?.headYawDeg).toBeCloseTo(9.1 * 0.65 + 26 * 0.35, 4);

    const third = bridge.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 1100);
    expect(third?.headYawDeg).toBeGreaterThan(18);
    expect(third?.focusedPersonaId).toBe('maya-santos');
  });

  it('prevents flip-flopping with enter <= 16 deg and exit > 20 deg hysteresis cone', () => {
    const bridge = createSpatialYawSessionBridge({
      activePersonas: ['maya-santos'],
      emaAlpha: 1,
      minIntervalMs: 0,
      env: ON_ENV,
    });

    // Outside enter cone (maya-santos = +26, yaw = +44 => dist 18 > 16)
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 44 }, 10)?.focusedPersonaId).toBeNull();
    // Enters cone at dist = 16 (yaw = 42)
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 42 }, 20)?.focusedPersonaId).toBe(
      'maya-santos'
    );
    // Holds focus while jittering between 16 and 20 deg distance (yaw = 45 => dist 19 <= 20)
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 45 }, 30)?.focusedPersonaId).toBe(
      'maya-santos'
    );
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 46 }, 40)?.focusedPersonaId).toBe(
      'maya-santos'
    );
    // Exits focus once strictly past exit cone (yaw = 47 => dist 21 > 20)
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 47 }, 50)?.focusedPersonaId).toBeNull();
    // Does not prematurely re-enter at dist = 18 until back inside <= 16 deg
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 44 }, 60)?.focusedPersonaId).toBeNull();
    expect(bridge.ingestPacket({ type: 'head_yaw', yawDeg: 42 }, 70)?.focusedPersonaId).toBe(
      'maya-santos'
    );
  });

  it('isolates per-session state and recenters binaural stereo audio when facing a persona', () => {
    const sessionA = createSpatialYawSessionBridge({
      activePersonas: ['ferni', 'maya-santos', 'peter-john'],
      sampleRate: 16_000,
      emaAlpha: 1,
      minIntervalMs: 0,
      env: ON_ENV,
    });
    const sessionB = createSpatialYawSessionBridge({
      activePersonas: ['ferni', 'maya-santos', 'peter-john'],
      sampleRate: 16_000,
      emaAlpha: 1,
      minIntervalMs: 0,
      env: ON_ENV,
    });

    sessionA.ingestPacket({ type: 'head_yaw', yawDeg: 26 }, 100);
    sessionB.ingestPacket({ type: 'head_yaw', yawDeg: -26 }, 100);
    expect(sessionA.getFocusedPersona()).toBe('maya-santos');
    expect(sessionB.getFocusedPersona()).toBe('peter-john');

    const mono = makeSineMono(320, 440, 16_000);
    const centeredOnMaya = channelRms(sessionA.resolveSeatAudio(mono, 'maya-santos'));
    expect(Math.abs(centeredOnMaya.left - centeredOnMaya.right)).toBeLessThan(0.03);

    sessionA.reset();
    expect(sessionA.getState()).toEqual({ headYawDeg: 0, focusedPersonaId: null });
    const uncenteredMaya = channelRms(sessionA.resolveSeatAudio(mono, 'maya-santos'));
    expect(uncenteredMaya.right).toBeGreaterThan(uncenteredMaya.left * 1.25);
  });

  it('blocks prototype-property injection in personas and never poisons binaural IIR state', () => {
    expect(seatAzimuthForPersona('toString')).toBe(0);
    expect(seatAzimuthForPersona('constructor')).toBe(0);
    expect(seatAzimuthForPersona('__proto__')).toBe(0);

    const bridge = createSpatialYawSessionBridge({
      sampleRate: 16_000,
      emaAlpha: 1,
      minIntervalMs: 0,
      env: ON_ENV,
    });
    const rawPayload = new TextEncoder().encode(
      '{"__proto__":{"polluted":true},"type":"head_yaw","yawDeg":26,"personas":["toString","constructor","__proto__","maya-santos"]}'
    );
    const state = bridge.ingestPacket(rawPayload, 100);
    expect(state).toEqual({ headYawDeg: 26, focusedPersonaId: 'maya-santos' });
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);

    const mono = makeSineMono(320, 440, 16_000);
    const protoAudio = channelRms(bridge.resolveSeatAudio(mono, 'toString'));
    expect(protoAudio.left).toBeGreaterThan(0.1);
    expect(protoAudio.right).toBeGreaterThan(0.1);

    // Ensure stateful IIR filter remains unpoisoned on subsequent calls
    const nextAudio = channelRms(bridge.resolveSeatAudio(mono, 'maya-santos'));
    expect(nextAudio.left).toBeGreaterThan(0.1);
    expect(nextAudio.right).toBeGreaterThan(0.1);

    // Inherited prototype properties cannot spoof head_yaw packets
    const inherited = Object.create({ type: 'head_yaw', yawDeg: 42 }) as Record<string, unknown>;
    expect(bridge.ingestPacket(inherited, 200)).toBeNull();
  });
});
