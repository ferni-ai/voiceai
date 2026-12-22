/**
 * Cross-replica Redis Pub/Sub synchronization for WebRTC audio quality telemetry.
 *
 * Eliminates the single-process RAM blind spot in `webrtc-quality-store.ts` across
 * horizontal Cloud Run replicas by broadcasting zero-PII numeric samples on
 * `CHANNELS.WEBRTC_QUALITY` (`ignoreSelf: true` deduplicates local echoes).
 *
 * Off by default unless `WEBRTC_QUALITY_REDIS_SYNC=on`. Never throws or blocks callers.
 *
 * @module services/analytics/webrtc-quality-sync
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { CHANNELS, getRedisPubSub, type PubSubMessage } from '../data/redis-pubsub.js';

const log = createLogger({ module: 'WebRtcQualitySync' });

export interface SyncedWebRtcQualitySample {
  timestampMs: number;
  rttMs?: number;
  jitterMs?: number;
  packetLossRate?: number;
  concealmentRatio?: number;
  jitterBufferDelayMs?: number;
  estimatedMos?: number;
}

interface PubSubLike {
  publish: (channel: string, data: unknown) => Promise<boolean>;
  subscribe: (
    channel: string,
    handler: (msg: PubSubMessage<unknown>) => void | Promise<void>
  ) => Promise<boolean>;
}

const optNonNegFinite = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;

function parseRemoteSample(raw: unknown): SyncedWebRtcQualitySample | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const timestampMs = optNonNegFinite(r.timestampMs);
  if (timestampMs === undefined || timestampMs <= 0) return null;
  const sample: SyncedWebRtcQualitySample = { timestampMs };
  const rttMs = optNonNegFinite(r.rttMs);
  const jitterMs = optNonNegFinite(r.jitterMs);
  const packetLossRate = optNonNegFinite(r.packetLossRate);
  const concealmentRatio = optNonNegFinite(r.concealmentRatio);
  const jitterBufferDelayMs = optNonNegFinite(r.jitterBufferDelayMs);
  const estimatedMos = optNonNegFinite(r.estimatedMos);
  if (rttMs !== undefined) sample.rttMs = rttMs;
  if (jitterMs !== undefined) sample.jitterMs = jitterMs;
  if (packetLossRate !== undefined) sample.packetLossRate = Math.min(1, packetLossRate);
  if (concealmentRatio !== undefined) sample.concealmentRatio = Math.min(1, concealmentRatio);
  if (jitterBufferDelayMs !== undefined) sample.jitterBufferDelayMs = jitterBufferDelayMs;
  if (estimatedMos !== undefined) sample.estimatedMos = Math.min(5, estimatedMos);
  return sample;
}

let subscribed = false;

/** Broadcasts a zero-PII WebRTC quality sample to peer replicas when enabled. */
export function publishWebRtcQualitySample(
  sample: SyncedWebRtcQualitySample,
  env: Env = process.env,
  pubsub?: PubSubLike
): void {
  if (!flagOn('WEBRTC_QUALITY_REDIS_SYNC', env)) return;
  try {
    const bus = pubsub ?? getRedisPubSub();
    void bus.publish(CHANNELS.WEBRTC_QUALITY, sample).catch((err) => {
      log.debug(
        { errorName: err instanceof Error ? err.name : 'unknown' },
        'WebRTC quality Redis publish skipped'
      );
    });
  } catch (err) {
    log.debug(
      { errorName: err instanceof Error ? err.name : 'unknown' },
      'WebRTC quality Redis publish failed'
    );
  }
}

/** Subscribes once per process to peer replicas' zero-PII WebRTC quality samples. */
export function ensureWebRtcQualitySubscription(
  onSample: (sample: SyncedWebRtcQualitySample) => void,
  env: Env = process.env,
  pubsub?: PubSubLike
): boolean {
  if (!flagOn('WEBRTC_QUALITY_REDIS_SYNC', env)) return false;
  if (!pubsub && subscribed) return true;
  if (!pubsub) subscribed = true;
  try {
    const bus = pubsub ?? getRedisPubSub();
    void bus
      .subscribe(CHANNELS.WEBRTC_QUALITY, (msg) => {
        const parsed = parseRemoteSample(msg.data);
        if (parsed) onSample(parsed);
      })
      .catch((err) => {
        if (!pubsub) subscribed = false;
        log.debug(
          { errorName: err instanceof Error ? err.name : 'unknown' },
          'WebRTC quality Redis subscribe skipped'
        );
      });
    return true;
  } catch (err) {
    if (!pubsub) subscribed = false;
    log.debug(
      { errorName: err instanceof Error ? err.name : 'unknown' },
      'WebRTC quality Redis subscribe failed'
    );
    return false;
  }
}
