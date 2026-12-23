import { describe, expect, it, vi } from 'vitest';
import { CHANNELS, type PubSubMessage } from '../../data/redis-pubsub.js';
import {
  ensureWebRtcQualitySubscription,
  publishWebRtcQualitySample,
  type SyncedWebRtcQualitySample,
} from '../webrtc-quality-sync.js';

describe('webrtc-quality-sync', () => {
  it('stays completely off by default when WEBRTC_QUALITY_REDIS_SYNC is off', () => {
    const publish = vi.fn(async () => true);
    const subscribe = vi.fn(async () => true);
    const bus = { publish, subscribe };

    publishWebRtcQualitySample({ timestampMs: 1_700_000_000_000, rttMs: 42 }, {}, bus);
    expect(ensureWebRtcQualitySubscription(() => undefined, {}, bus)).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('publishes zero-PII numeric samples and ingests valid remote replica samples', () => {
    const handlers: Array<(msg: PubSubMessage<unknown>) => void | Promise<void>> = [];
    const publish = vi.fn(async () => true);
    const subscribe = vi.fn(
      async (_channel: string, handler: (msg: PubSubMessage<unknown>) => void | Promise<void>) => {
        handlers.push(handler);
        return true;
      }
    );
    const bus = { publish, subscribe };
    const env = { WEBRTC_QUALITY_REDIS_SYNC: 'on' };

    const sample: SyncedWebRtcQualitySample = {
      timestampMs: 1_700_000_000_000,
      rttMs: 55,
      jitterMs: 6,
      packetLossRate: 0.01,
      estimatedMos: 4.1,
    };
    publishWebRtcQualitySample(sample, env, bus);
    expect(publish).toHaveBeenCalledWith(CHANNELS.WEBRTC_QUALITY, sample);

    const received: SyncedWebRtcQualitySample[] = [];
    expect(ensureWebRtcQualitySubscription((s) => received.push(s), env, bus)).toBe(true);
    expect(subscribe).toHaveBeenCalledTimes(1);

    // Valid remote sample with extra untrusted string fields stripped (zero PII)
    handlers[0]?.({
      channel: CHANNELS.WEBRTC_QUALITY,
      timestamp: 1_700_000_000_001,
      sourceInstanceId: 'replica-2',
      data: {
        timestampMs: 1_700_000_000_000,
        rttMs: 80,
        packetLossRate: 1.5, // clamped to 1
        estimatedMos: 4.3,
        userId: 'must-be-dropped',
      },
    });
    // Malformed / negative timestamp rejected
    handlers[0]?.({
      channel: CHANNELS.WEBRTC_QUALITY,
      timestamp: 1_700_000_000_002,
      sourceInstanceId: 'replica-2',
      data: { timestampMs: -1, rttMs: 10 },
    });

    expect(received).toEqual([
      {
        timestampMs: 1_700_000_000_000,
        rttMs: 80,
        packetLossRate: 1,
        estimatedMos: 4.3,
      },
    ]);
  });
});
