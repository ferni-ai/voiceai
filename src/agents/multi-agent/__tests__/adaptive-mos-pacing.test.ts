import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directorSessions } from '../../../speech/tts-gateway/director/index.js';
import { noteLiveSession } from '../../../tools/registry/live-session.js';
import { installAdaptiveMosPacing } from '../adaptive-mos-pacing.js';
import {
  cleanupSessionFrontierRuntime,
  getSessionNetworkPacingCue,
} from '../frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';

const mockSummary = vi.hoisted(() => ({
  sampleCount: 0,
  p50RttMs: null as number | null,
  p95RttMs: null as number | null,
  p95JitterMs: null as number | null,
  avgPacketLossRate: null as number | null,
  avgConcealmentRatio: null as number | null,
  p95JitterBufferDelayMs: null as number | null,
  avgEstimatedMos: null as number | null,
  p10EstimatedMos: null as number | null,
  mosBand: null as 'excellent' | 'good' | 'fair' | 'poor' | 'bad' | null,
  degradedSessions: 0,
}));
vi.mock('../../../services/analytics/webrtc-quality-store.js', () => ({
  getWebRtcQualitySummary: () => mockSummary,
}));
const encode = (obj: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(obj));

function makeHarness(sessionId: string) {
  const sessionEmitter = new EventEmitter();
  const roomEmitter = new EventEmitter();
  const cleanupFunctions: Array<() => void> = [];
  const fakeSession = {
    userData: { personaId: 'ferni' },
  } as unknown as LiveCallBehaviorsInput['session'];
  const unnoteRoom = noteLiveSession(fakeSession, sessionId, roomEmitter as never);
  const input: LiveCallBehaviorsInput = {
    session: fakeSession,
    sessionWithEvents: { on: (ev, fn) => void sessionEmitter.on(ev, fn) },
    sessionEventHandlers: [],
    cleanupFunctions,
    sessionId,
    userId: 'user-1',
  };
  return {
    input,
    cleanupFunctions,
    roomEmitter,
    sessionEmitter,
    teardown: () => {
      for (const fn of cleanupFunctions) fn();
      unnoteRoom();
      directorSessions.clear(sessionId);
      cleanupSessionFrontierRuntime(sessionId);
    },
  };
}

afterEach(() => {
  Object.assign(mockSummary, {
    sampleCount: 0,
    p95RttMs: null,
    p95JitterMs: null,
    avgPacketLossRate: null,
    avgConcealmentRatio: null,
    p95JitterBufferDelayMs: null,
    avgEstimatedMos: null,
    mosBand: null,
  });
});

describe('installAdaptiveMosPacing (ADAPTIVE_MOS_VOICE_PACING)', () => {
  it('fails closed when off and ignores invalid datachannel payloads when on', () => {
    const off = makeHarness('mos-off');
    const bad = makeHarness('mos-invalid');
    try {
      expect(installAdaptiveMosPacing(off.input, {})).toBeNull();
      expect(off.cleanupFunctions).toHaveLength(0);
      expect(getSessionNetworkPacingCue('mos-off')).toBeNull();

      installAdaptiveMosPacing(bad.input, { ADAPTIVE_MOS_VOICE_PACING: 'on' });
      for (const p of [
        new TextEncoder().encode('{bad'),
        new Uint8Array(600),
        encode({ type: 'other', rttMs: 999 }),
        encode({ type: 'webrtc_quality', rttMs: -50 }),
        encode({ type: 'webrtc_quality', rttMs: 'bad' }),
      ]) {
        bad.roomEmitter.emit('dataReceived', p);
      }
      expect(getSessionNetworkPacingCue('mos-invalid')).toBeNull();
    } finally {
      off.teardown();
      bad.teardown();
    }
  });

  it('debounces degradation (2 samples) and recovery (3 samples) while modulating TTS speed', () => {
    const h = makeHarness('mos-hysteresis');
    try {
      directorSessions.update('mos-hysteresis', 'ferni', { emotion: 'warm', speed: 1.0 });
      expect(installAdaptiveMosPacing(h.input, { ADAPTIVE_MOS_VOICE_PACING: 'on' })).not.toBeNull();

      h.roomEmitter.emit(
        'dataReceived',
        encode({ type: 'webrtc_quality', rttMs: 480, packetLossRate: 0.08 })
      );
      expect(getSessionNetworkPacingCue('mos-hysteresis')).toBeNull();
      expect(directorSessions.get('mos-hysteresis', 'ferni').speed).toBe(1.0);

      h.roomEmitter.emit(
        'dataReceived',
        encode({ type: 'webrtc_quality', rttMs: 510, packetLossRate: 0.09 })
      );
      expect(getSessionNetworkPacingCue('mos-hysteresis')).toContain('10-16 words');
      expect(directorSessions.get('mos-hysteresis', 'ferni')).toMatchObject({
        speed: 0.92,
        emotion: 'warm',
      });

      const clean = encode({
        type: 'webrtc_quality',
        rttMs: 45,
        jitterMs: 4,
        packetLossRate: 0,
        concealmentRatio: 0,
      });
      h.roomEmitter.emit('dataReceived', clean);
      h.roomEmitter.emit('dataReceived', clean);
      expect(getSessionNetworkPacingCue('mos-hysteresis')).toContain('10-16 words');
      h.roomEmitter.emit('dataReceived', clean);
      expect(getSessionNetworkPacingCue('mos-hysteresis')).toBeNull();
      expect(directorSessions.get('mos-hysteresis', 'ferni').speed).toBe(1.0);
    } finally {
      h.teardown();
    }
  });

  it('uses fleet summary fallback on final turns and restores baseline speed on cleanup', () => {
    const h = makeHarness('mos-fleet');
    try {
      directorSessions.update('mos-fleet', 'ferni', { speed: 1.02 });
      installAdaptiveMosPacing(h.input, { ADAPTIVE_MOS_VOICE_PACING: 'on' });
      Object.assign(mockSummary, {
        sampleCount: 6,
        p95RttMs: 260,
        avgPacketLossRate: 0.025,
        avgEstimatedMos: 3.6,
      });

      h.sessionEmitter.emit('user_input_transcribed', { isFinal: false });
      h.sessionEmitter.emit('user_input_transcribed', { isFinal: true });
      expect(getSessionNetworkPacingCue('mos-fleet')).toBeNull();
      h.sessionEmitter.emit('user_input_transcribed', { isFinal: true });
      expect(getSessionNetworkPacingCue('mos-fleet')).toContain('slightly strained');
      expect(directorSessions.get('mos-fleet', 'ferni').speed).toBe(0.98);

      for (const fn of h.cleanupFunctions) fn();
      expect(getSessionNetworkPacingCue('mos-fleet')).toBeNull();
      expect(directorSessions.get('mos-fleet', 'ferni').speed).toBe(1.02);
    } finally {
      h.teardown();
    }
  });
});
