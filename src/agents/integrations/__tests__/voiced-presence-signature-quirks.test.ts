/**
 * Integration tests for `startVoicedPresence` signature-quirks wiring:
 * - Flag-off parity: injected `signatureSelector` and `motifPort` are never called or mutated.
 * - Flag-on wiring: quiet `sung-hum` plays the real 4-note Ferni motif and `toolHum` plays
 *   organic persona thinking textures, strictly gated on `playfulGate` (`quirksAllowed`).
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { voice } from '@livekit/agents';
import { FERNI_MOTIF_SPEC, PERSONA_THINKING_TEXTURES } from '../../shared/reaction-clips.js';
import type { MotifScarcityPort, PresenceSignatureSelector } from '../presence-tune.js';
import type { PlayfulGateSnapshot } from '../quirk-gate.js';
import { startVoicedPresence, voicedHumFor } from '../voiced-presence.js';

const pcm = (): ArrayBuffer => new Int16Array(2400).fill(4000).buffer;

const OPEN_SNAPSHOT: PlayfulGateSnapshot = {
  state: 'none',
  audienceScope: 'solo_verified_owner',
  sessionPlayfulness: 'subtle',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
};

function makeFakeSession(): {
  session: EventEmitter & { userData: unknown };
  warmUp: () => void;
} {
  const session = new EventEmitter() as EventEmitter & { userData: unknown };
  session.userData = {};
  const agent = (s: string): boolean =>
    session.emit(voice.AgentSessionEventTypes.AgentStateChanged, { newState: s });
  const warmUp = (): void => {
    for (let i = 0; i < 3; i++) {
      agent('speaking');
      agent('listening');
    }
  };
  return { session, warmUp };
}

function makeDirect(): {
  labels: string[];
  track: {
    playing: boolean;
    play: (_pcm: ArrayBuffer, _v: number, label: string) => boolean;
    stop: () => void;
  };
} {
  const labels: string[] = [];
  const track = {
    playing: false,
    play: (_pcm: ArrayBuffer, _v: number, label: string): boolean => {
      labels.push(label);
      return true;
    },
    stop: (): void => {},
  };
  return { labels, track };
}

function makePortSpy(): MotifScarcityPort & {
  setCallCountSpy: ReturnType<typeof vi.fn>;
  setLastMotifCallSpy: ReturnType<typeof vi.fn>;
  setLastTextureCallSpy: ReturnType<typeof vi.fn>;
} {
  let calls = 0;
  let lastMotif: number | null = null;
  const lastTextures = new Map<string, number>();
  const setCallCountSpy = vi.fn((c: number) => {
    calls = c;
  });
  const setLastMotifCallSpy = vi.fn((c: number) => {
    lastMotif = c;
  });
  const setLastTextureCallSpy = vi.fn((p: string, c: number) => {
    lastTextures.set(p, c);
  });
  return {
    getCallCount: () => calls,
    setCallCount: setCallCountSpy,
    getLastMotifCall: () => lastMotif,
    setLastMotifCall: setLastMotifCallSpy,
    getLastTextureCall: (p) => lastTextures.get(p) ?? null,
    setLastTextureCall: setLastTextureCallSpy,
    setCallCountSpy,
    setLastMotifCallSpy,
    setLastTextureCallSpy,
  };
}

const AFTERNOON_UTC = (): Date => new Date('2026-10-12T15:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('startVoicedPresence signature-quirks wiring', () => {
  it('flag off / unset: never calls injected signatureSelector or mutates motifPort', () => {
    for (const env of [
      { VOICED_PRESENCE: 'on', PRESENCE_SOUNDS: 'on', PERSONA_SIGNATURE_QUIRKS: 'off' },
      { VOICED_PRESENCE: 'on', PRESENCE_SOUNDS: 'on' },
    ]) {
      const { session, warmUp } = makeFakeSession();
      const { labels, track } = makeDirect();
      const selectorSpy: PresenceSignatureSelector = {
        beginCall: vi.fn(() => 1),
        selectMotif: vi.fn(),
        selectThinkingTexture: vi.fn(),
      };
      const voiced = startVoicedPresence({
        session: session as never,
        direct: track,
        mixerBusy: () => false,
        getClip: pcm,
        personaId: () => 'ferni',
        rng: () => 0.1,
        now: AFTERNOON_UTC,
        playfulGate: () => OPEN_SNAPSHOT,
        signatureSelector: selectorSpy,
        env,
      });
      expect(voiced).not.toBeNull();
      const hum = voicedHumFor(session);
      const buf = hum?.next();
      if (buf) hum?.play(buf, 0.8);
      warmUp();
      vi.advanceTimersByTime(10_000);
      voiced?.close();

      expect(selectorSpy.beginCall).not.toHaveBeenCalled();
      expect(selectorSpy.selectMotif).not.toHaveBeenCalled();
      expect(selectorSpy.selectThinkingTexture).not.toHaveBeenCalled();
      expect(labels).not.toContain(FERNI_MOTIF_SPEC.voicedTranscript);

      const { session: s2, warmUp: warmUp2 } = makeFakeSession();
      const { labels: labels2, track: track2 } = makeDirect();
      const portSpy = makePortSpy();
      const voiced2 = startVoicedPresence({
        session: s2 as never,
        direct: track2,
        mixerBusy: () => false,
        getClip: pcm,
        personaId: () => 'ferni',
        rng: () => 0.1,
        now: AFTERNOON_UTC,
        playfulGate: () => OPEN_SNAPSHOT,
        motifPort: portSpy,
        env,
      });
      warmUp2();
      vi.advanceTimersByTime(10_000);
      voiced2?.close();

      expect(portSpy.setCallCountSpy).not.toHaveBeenCalled();
      expect(portSpy.setLastMotifCallSpy).not.toHaveBeenCalled();
      expect(portSpy.setLastTextureCallSpy).not.toHaveBeenCalled();
      expect(labels2).not.toContain(FERNI_MOTIF_SPEC.voicedTranscript);
    }
  });

  it('flag on: plays real 4-note Ferni motif on quiet sung-hum and tracks scarcity via motifPort', () => {
    const env = { VOICED_PRESENCE: 'on', PRESENCE_SOUNDS: 'on', PERSONA_SIGNATURE_QUIRKS: 'on' };
    const { session, warmUp } = makeFakeSession();
    const { labels, track } = makeDirect();
    const portSpy = makePortSpy();

    const voiced = startVoicedPresence({
      session: session as never,
      direct: track,
      mixerBusy: () => false,
      getClip: pcm,
      personaId: () => 'ferni',
      rng: () => 0.1,
      now: AFTERNOON_UTC,
      playfulGate: () => OPEN_SNAPSHOT,
      motifPort: portSpy,
      env,
    });
    expect(voiced).not.toBeNull();
    warmUp();
    vi.advanceTimersByTime(10_000);
    voiced?.close();

    expect(portSpy.getCallCount()).toBe(1);
    expect(portSpy.getLastMotifCall()).toBe(1);
    expect(labels).toContain(FERNI_MOTIF_SPEC.voicedTranscript);
  });

  it('flag on: routes persona thinking textures through toolHum and fails closed when playfulGate blocks', () => {
    const env = { VOICED_PRESENCE: 'on', PRESENCE_SOUNDS: 'on', PERSONA_SIGNATURE_QUIRKS: 'on' };
    const { session } = makeFakeSession();
    const { labels, track } = makeDirect();
    const portSpy = makePortSpy();

    const voiced = startVoicedPresence({
      session: session as never,
      direct: track,
      mixerBusy: () => false,
      getClip: pcm,
      personaId: () => 'peter-john',
      rng: () => 0.1,
      now: AFTERNOON_UTC,
      playfulGate: () => OPEN_SNAPSHOT,
      motifPort: portSpy,
      env,
    });
    const hum = voicedHumFor(session);
    const buf = hum?.next();
    expect(buf).not.toBeNull();
    if (!buf) throw new Error('expected thinking texture buffer');
    expect(hum?.play(buf, 0.8)).toBe(true);
    voiced?.close();

    expect(PERSONA_THINKING_TEXTURES['peter-john'].takes).toContain(labels[0]);
    expect(portSpy.getLastTextureCall('peter-john')).toBe(1);

    // Blocked snapshot: motif and persona thinking textures must not fire.
    const { session: blockedSession, warmUp: warmBlocked } = makeFakeSession();
    const { labels: blockedLabels, track: blockedTrack } = makeDirect();
    const blockedPort = makePortSpy();
    const blockedVoiced = startVoicedPresence({
      session: blockedSession as never,
      direct: blockedTrack,
      mixerBusy: () => false,
      getClip: pcm,
      personaId: () => 'ferni',
      rng: () => 0.1,
      now: AFTERNOON_UTC,
      playfulGate: () => ({ ...OPEN_SNAPSHOT, state: 'acute' }),
      motifPort: blockedPort,
      env,
    });
    const blockedHum = voicedHumFor(blockedSession);
    const blockedBuf = blockedHum?.next();
    if (blockedBuf) blockedHum?.play(blockedBuf, 0.8);
    warmBlocked();
    vi.advanceTimersByTime(10_000);
    blockedVoiced?.close();

    expect(blockedPort.getLastMotifCall()).toBeNull();
    expect(blockedPort.getLastTextureCall('ferni')).toBeNull();
    expect(blockedLabels).not.toContain(FERNI_MOTIF_SPEC.voicedTranscript);
  });
});
