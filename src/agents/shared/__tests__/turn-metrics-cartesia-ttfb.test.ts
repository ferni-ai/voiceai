import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = new Map<string, Array<{ level: string; args: unknown[] }>>();

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (ctx: string | { module?: string }) => {
    const mod = typeof ctx === 'string' ? ctx : (ctx.module ?? 'unknown');
    const push =
      (level: string) =>
      (...args: unknown[]) => {
        const list = logRecords.get(mod) ?? [];
        list.push({ level, args });
        logRecords.set(mod, list);
      };
    return {
      debug: push('debug'),
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
    };
  },
}));

import {
  createFirstAudioObserver,
  onGatewayFirstAudio,
} from '../../../speech/tts-gateway/first-audio-observer.js';
import {
  attachTurnMetrics,
  createTurnMetricsHandler,
  TurnMetricsAggregator,
  type TurnMetricsRecord,
} from '../turn-metrics.js';

const PII_CANARIES = ['elena.vance@example.test', '555-019-4821', 'Elena Vance'];

describe('Cartesia gateway TTS TTFB propagation', () => {
  beforeEach(() => {
    logRecords.clear();
  });

  it('populates ttsTtfbMs (minus pushMs), responseLatencyMs, and ttsFirstAudioAtMs on streaming overlap', () => {
    const agg = new TurnMetricsAggregator();
    const t0 = 1_700_000_000_000;
    agg.add({ type: 'eou_metrics', endOfUtteranceDelayMs: 120, lastSpeakingTimeMs: t0 });
    agg.addGatewayFirstAudio({
      ttfbMs: 85,
      firstAudioAtMs: t0 + 485,
      pushMs: 12,
    });
    const rec = agg.add({ type: 'llm_metrics', ttftMs: 280, durationMs: 410 });
    expect(rec).not.toBeNull();
    expect(rec?.ttsTtfbMs).toBe(73);
    expect(rec?.ttsFirstAudioAtMs).toBe(t0 + 485);
    expect(rec?.responseLatencyMs).toBe(485);
  });

  it('populates ttsTtfbMs when Cartesia gateway first audio arrives after llm_metrics (sequential)', () => {
    const records: Array<TurnMetricsRecord & { sessionId: string }> = [];
    const handler = createTurnMetricsHandler('sess-cartesia-seq', (r) => records.push(r));
    const t0 = Date.now() - 420;
    try {
      handler({
        metrics: { type: 'eou_metrics', endOfUtteranceDelayMs: 90, lastSpeakingTimeMs: t0 },
      });
      handler({
        metrics: { type: 'llm_metrics', ttftMs: 220, durationMs: 300 },
      });
      expect(records).toHaveLength(0);

      const obs = createFirstAudioObserver({ sessionId: 'sess-cartesia-seq', startTime: t0 + 300 });
      obs();

      expect(records).toHaveLength(1);
      expect(records[0].ttsTtfbMs).toBeGreaterThan(50);
      expect(records[0].ttsFirstAudioAtMs).not.toBeNull();
      expect(records[0].responseLatencyMs).toBeGreaterThanOrEqual(350);
    } finally {
      handler.detach();
    }
  });

  it('wires attachTurnMetrics automatically to first-audio-observer and isolates sessions', () => {
    const bus = new EventEmitter();
    const observed: Array<TurnMetricsRecord & { sessionId: string }> = [];
    const detach = attachTurnMetrics(bus, 'sess-cartesia-attached', (r) => observed.push(r));
    const t0 = Date.now() - 400;
    try {
      bus.emit('metrics_collected', {
        metrics: {
          type: 'eou_metrics',
          endOfUtteranceDelayMs: 100,
          transcriptionDelayMs: 40,
          lastSpeakingTimeMs: t0,
        },
      });
      // Other session audio must not leak into this session's turn.
      const otherObs = createFirstAudioObserver({ sessionId: 'sess-other', startTime: t0 + 250 });
      otherObs();
      expect(observed).toHaveLength(0);

      const obs = createFirstAudioObserver({
        sessionId: 'sess-cartesia-attached',
        startTime: t0 + 260,
      });
      obs();
      bus.emit('metrics_collected', {
        metrics: { type: 'llm_metrics', ttftMs: 180, durationMs: 240 },
      });
      expect(observed).toHaveLength(1);
      expect(observed[0].ttsTtfbMs).toBeGreaterThan(50);
      expect(observed[0].ttsFirstAudioAtMs).not.toBeNull();
      expect(observed[0].responseLatencyMs).toBeGreaterThanOrEqual(350);
    } finally {
      detach();
    }
  });

  it('preserves legacy null ttsTtfbMs when neither tts_metrics nor gateway audio arrives', () => {
    const agg = new TurnMetricsAggregator();
    agg.add({ type: 'eou_metrics', endOfUtteranceDelayMs: 110 });
    agg.add({ type: 'llm_metrics', ttftMs: 210, durationMs: 300 });
    const rec = agg.add({ type: 'eou_metrics', endOfUtteranceDelayMs: 95 });
    expect(rec).not.toBeNull();
    expect(rec?.ttsTtfbMs).toBeNull();
    expect(rec?.ttsFirstAudioAtMs).toBeNull();
    expect(rec?.responseLatencyMs).toBeNull();
  });

  it('passes exact firstAudioAtMs through onGatewayFirstAudio and logs zero PII', () => {
    let seenAt: number | undefined;
    const unsub = onGatewayFirstAudio((_sid, _ttfb, _push, _holds, firstAudioAtMs) => {
      seenAt = firstAudioAtMs;
    });
    const emitted: Array<TurnMetricsRecord & { sessionId: string }> = [];
    const bus = new EventEmitter();
    const detach = attachTurnMetrics(bus, 'sess-pii-check', (r) => emitted.push(r));
    try {
      bus.emit('metrics_collected', {
        metrics: {
          type: 'eou_metrics',
          endOfUtteranceDelayMs: 95,
          lastSpeakingTimeMs: Date.now() - 300,
        },
      });
      const obs = createFirstAudioObserver({
        sessionId: 'sess-pii-check',
        startTime: Date.now() - 75,
      });
      obs();
      bus.emit('metrics_collected', {
        metrics: { type: 'llm_metrics', ttftMs: 170, durationMs: 230 },
      });
      expect(typeof seenAt).toBe('number');
      expect(seenAt).toBeGreaterThan(0);
      expect(emitted).toHaveLength(1);
      expect(emitted[0].ttsFirstAudioAtMs).toBe(seenAt);

      const hits = logRecords.get('GatewayTTSNode') ?? [];
      expect(hits.length).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(hits);
      for (const pii of PII_CANARIES) {
        expect(serialized).not.toContain(pii);
      }
    } finally {
      unsub();
      detach();
    }
  });
});
