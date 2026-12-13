import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../utils/safe-logger.js');

import {
  DEFAULT_OTLP_ENDPOINT,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SLOW_TURN_MS,
  OtlpTraceExporter,
  evaluateSampling,
  parseSampleRate,
  serializeOtlpTracePayload,
} from '../otlp-exporter.js';
import { VoiceSpanRecorder } from '../voice-span-recorder.js';

import type { OtlpExportPayload, OtlpFetchFn } from '../otlp-exporter.js';
import type { VoiceSpan } from '../voice-span-recorder.js';

const ENABLED_ENV = {
  VOICE_DISTRIBUTED_TRACING: 'on',
  TRACE_SAMPLE_RATE: '0.1',
  GOOGLE_CLOUD_PROJECT: 'johnb-2025',
} as const;
const DISABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'off' } as const;

function makeSpan(overrides: Partial<VoiceSpan> = {}): VoiceSpan {
  return {
    traceId: overrides.traceId ?? '01000000000000000000000000000001',
    spanId: overrides.spanId ?? '1111111111111111',
    parentSpanId: overrides.parentSpanId ?? '2222222222222222',
    kind: overrides.kind ?? 'tts_ttfb',
    status: overrides.status ?? 'ok',
    startTimeMs: overrides.startTimeMs ?? 1_760_000_000_000,
    endTimeMs: overrides.endTimeMs ?? 1_760_000_000_180,
    durationMs: overrides.durationMs ?? 180,
    durationClamped: overrides.durationClamped ?? false,
    attributes: overrides.attributes ?? {
      stage: 'tts_ttfb',
      platform: 'ios',
      persona: 'ferni',
      model: 'cartesia-sonic',
      status: 'ok',
      turnSeq: 1,
    },
  };
}

describe('otlp-exporter', () => {
  describe('flag-off parity and sampling rules', () => {
    it('does not enqueue or invoke fetch when VOICE_DISTRIBUTED_TRACING is off', async () => {
      const fetchSpy = vi.fn<OtlpFetchFn>();
      const exporter = new OtlpTraceExporter({
        env: DISABLED_ENV,
        sampleRate: 1,
        fetchImpl: fetchSpy,
        getAuthToken: async () => 'token',
      });

      expect(exporter.enqueue(makeSpan())).toBe(false);
      const res = await exporter.flush();
      expect(res.exportedCount).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('parses TRACE_SAMPLE_RATE cleanly with clamping and defaults', () => {
      expect(DEFAULT_SAMPLE_RATE).toBe(0.1);
      expect(DEFAULT_SLOW_TURN_MS).toBe(2000);
      expect(parseSampleRate(undefined)).toBe(0.1);
      expect(parseSampleRate('')).toBe(0.1);
      expect(parseSampleRate('not-a-number')).toBe(0.1);
      expect(parseSampleRate('-0.5')).toBe(0);
      expect(parseSampleRate('2.5')).toBe(1);
      expect(parseSampleRate('0.25')).toBe(0.25);
    });

    it('samples 100% of errors, slow turns (>2000ms), and canary spans, and applies deterministic baseline', () => {
      const cfg = { baselineRate: 0.1, slowTurnThresholdMs: 2000 };

      expect(
        evaluateSampling(
          makeSpan({ traceId: 'ffffffff000000000000000000000001', status: 'error' }),
          cfg
        )
      ).toEqual({ sampled: true, reason: 'error' });

      expect(
        evaluateSampling(
          makeSpan({ traceId: 'ffffffff000000000000000000000001', durationMs: 2001 }),
          cfg
        )
      ).toEqual({ sampled: true, reason: 'slow_turn' });

      expect(
        evaluateSampling(
          makeSpan({
            traceId: 'ffffffff000000000000000000000001',
            attributes: { isCanary: true, stage: 'llm_ttft', status: 'ok' },
          }),
          cfg
        )
      ).toEqual({ sampled: true, reason: 'canary' });

      // Deterministic baseline on traceId prefix
      const lowHash = makeSpan({ traceId: '00000001000000000000000000000001' });
      const highHash = makeSpan({ traceId: 'ffffffff000000000000000000000001' });
      expect(evaluateSampling(lowHash, cfg)).toEqual({ sampled: true, reason: 'baseline' });
      expect(evaluateSampling(lowHash, cfg)).toEqual({ sampled: true, reason: 'baseline' });
      expect(evaluateSampling(highHash, cfg)).toEqual({ sampled: false, reason: 'none' });
      expect(evaluateSampling(highHash, { baselineRate: 0, slowTurnThresholdMs: 2000 })).toEqual({
        sampled: false,
        reason: 'none',
      });
      expect(evaluateSampling(highHash, { baselineRate: 1, slowTurnThresholdMs: 2000 })).toEqual({
        sampled: true,
        reason: 'baseline',
      });
    });
  });

  describe('OTLP/HTTP JSON payload export', () => {
    it('exports OTLP JSON to GCP Cloud Trace endpoint with bearer token and project header', async () => {
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: OtlpExportPayload | undefined;

      const fetchImpl: OtlpFetchFn = async (url, init) => {
        capturedUrl = url;
        capturedHeaders = (init.headers ?? {}) as Record<string, string>;
        capturedBody = JSON.parse(String(init.body)) as OtlpExportPayload;
        return new Response('{}', { status: 200 });
      };

      const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV });
      const span = recorder.recordSpan({
        kind: 'llm_ttft',
        startTimeMs: 1_760_000_000_000,
        endTimeMs: 1_760_000_000_450,
        attributes: {
          platform: 'web',
          persona: 'ferni',
          model: 'gemini-3.5-flash',
          tokenCount: 512,
          userTranscript: 'Sam Rivera',
          email: 'sam@example.com',
        },
      });
      expect(span).not.toBeNull();
      if (span === null) return;

      const exporter = new OtlpTraceExporter({
        env: ENABLED_ENV,
        sampleRate: 1,
        batchSize: 10,
        fetchImpl,
        getAuthToken: async () => 'adc-test-token',
      });

      expect(exporter.enqueue(span)).toBe(true);
      const result = await exporter.flush();
      expect(result).toEqual({ exportedCount: 1, ok: true, timedOut: false, statusCode: 200 });
      expect(capturedUrl).toBe(DEFAULT_OTLP_ENDPOINT);
      expect(capturedHeaders.authorization).toBe('Bearer adc-test-token');
      expect(capturedHeaders['x-goog-user-project']).toBe('johnb-2025');

      const otlpSpan = capturedBody?.resourceSpans[0]?.scopeSpans[0]?.spans[0];
      expect(otlpSpan?.name).toBe('llm_ttft');
      expect(otlpSpan?.status.code).toBe(1);
      const serialized = JSON.stringify(capturedBody);
      expect(serialized).not.toContain('Sam Rivera');
      expect(serialized).not.toContain('sam@example.com');

      const directPayload = serializeOtlpTracePayload([{ span, sampledReason: 'baseline' }]);
      expect(directPayload.resourceSpans[0]?.scopeSpans[0]?.spans).toHaveLength(1);
      await exporter.shutdown();
    });

    it('handles non-2xx responses without throwing and tracks failedBatchCount', async () => {
      const exporter = new OtlpTraceExporter({
        env: ENABLED_ENV,
        sampleRate: 1,
        fetchImpl: async () => new Response('rate limited', { status: 429 }),
        getAuthToken: async () => 'token',
      });

      exporter.enqueue(makeSpan());
      const res = await exporter.flush();
      expect(res.ok).toBe(false);
      expect(res.statusCode).toBe(429);
      expect(exporter.getStats().failedBatchCount).toBe(1);
      await exporter.shutdown();
    });
  });

  describe('non-blocking backpressure and hard timeout under 30s endpoint stall', () => {
    it('never blocks enqueue() and drops cleanly on backpressure when OTLP endpoint stalls 30s', async () => {
      const logLines: string[] = [];
      const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        logLines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      });

      try {
        const stalledFetch: OtlpFetchFn = (_url, init) =>
          new Promise<Response>((resolve, reject) => {
            const timer = setTimeout(() => resolve(new Response('{}', { status: 200 })), 30_000);
            timer.unref();
            init.signal?.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(new Error('aborted'));
            });
          });

        const exporter = new OtlpTraceExporter({
          env: ENABLED_ENV,
          sampleRate: 1,
          batchSize: 2,
          maxQueueSize: 4,
          maxInFlight: 1,
          requestTimeoutMs: 60,
          flushIntervalMs: 5000,
          fetchImpl: stalledFetch,
          getAuthToken: async () => 'token',
        });

        const start = performance.now();
        let accepted = 0;
        let dropped = 0;
        for (let i = 0; i < 20; i += 1) {
          if (exporter.enqueue(makeSpan({ spanId: `${String(i + 1).padStart(16, '0')}` }))) {
            accepted += 1;
          } else {
            dropped += 1;
          }
        }
        const elapsedMs = performance.now() - start;

        // Strictly non-blocking synchronous enqueue (< 1ms/call, < 20ms total for 20 calls)
        expect(elapsedMs).toBeLessThan(20);
        expect(accepted).toBeGreaterThan(0);
        expect(dropped).toBeGreaterThan(0);
        expect(exporter.getStats().droppedBackpressureCount).toBe(dropped);

        // Wait for hard timeout (60ms) to abort the 30s stalled batch cleanly
        await exporter.shutdown();
        const stats = exporter.getStats();
        expect(stats.timedOutBatchCount).toBeGreaterThanOrEqual(1);
        expect(stats.failedBatchCount).toBeGreaterThanOrEqual(1);

        // Verify structured logging with zero PII
        expect(logLines.length).toBeGreaterThanOrEqual(1);
        const combined = logLines.join('\n');
        expect(combined).toContain('otlp-exporter');
        expect(combined).not.toContain('Sam Rivera');
        expect(combined).not.toContain('555-0199');
        expect(combined).not.toContain('sam@example.com');
      } finally {
        stderrSpy.mockRestore();
      }
    });
  });
});
