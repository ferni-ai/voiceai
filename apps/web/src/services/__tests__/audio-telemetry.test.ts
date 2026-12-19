import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_AUDIO_TELEMETRY_TOPIC,
  classifyAudioDeviceLabel,
  extractWebRtcStats,
  startWebAudioTelemetry,
} from '../audio-telemetry.js';

describe('web client audio telemetry emitter', () => {
  it('classifies device labels into coarse physical route enums without leaking raw names', () => {
    expect(classifyAudioDeviceLabel('AirPods Pro (Seth)')).toBe('airpods');
    expect(classifyAudioDeviceLabel('MacBook Pro Speakers')).toBe('speakerphone');
    expect(classifyAudioDeviceLabel('Sony WH-1000XM5 Headset')).toBe('headset');
    expect(classifyAudioDeviceLabel('Tesla Model 3 Hands-Free')).toBe('car_bluetooth');
    expect(classifyAudioDeviceLabel(undefined)).toBe('unknown');
  });

  it('extracts RTT, jitter, and packet loss from RTCStatsReport entries', () => {
    const stats = extractWebRtcStats([
      { type: 'candidate-pair', state: 'succeeded', currentRoundTripTime: 0.245 },
      { type: 'remote-inbound-rtp', kind: 'audio', jitter: 0.032, fractionLost: 0.035 },
    ]);
    expect(stats.rttMs).toBe(245);
    expect(stats.jitterMs).toBe(32);
    expect(stats.packetLossPct).toBe(3.5);
  });

  it('publishes lossy JSON payload on ferni.audio_telemetry topic', async () => {
    const publishData = vi.fn().mockResolvedValue(undefined);
    const emitter = startWebAudioTelemetry(
      { localParticipant: { publishData } },
      {
        intervalMs: 60_000,
        getRoute: () => 'airpods',
        getOsAecActive: () => true,
        getMicMuted: () => false,
        getWebRtcStats: () => Promise.resolve({ rttMs: 42, jitterMs: 5, packetLossPct: 0 }),
      }
    );

    await emitter.sendNow();
    emitter.stop();

    expect(publishData).toHaveBeenCalled();
    const [bytes, opts] = publishData.mock.calls[0] as [Uint8Array, { reliable: boolean; topic: string }];
    expect(opts).toEqual({ reliable: false, topic: CLIENT_AUDIO_TELEMETRY_TOPIC });
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    expect(parsed.type).toBe('client_audio_telemetry');
    expect(parsed.audioRoute).toBe('airpods');
    expect(parsed.osAecActive).toBe(true);
    expect(parsed.webrtcRttMs).toBe(42);
    expect(parsed.jitterMs).toBe(5);
  });
});
