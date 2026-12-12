import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../utils/safe-logger.js');

import {
  MAX_ACTIVE_SPANS,
  VOICE_SPAN_KINDS,
  VoiceSpanRecorder,
  sanitizeSpanAttributes,
} from '../voice-span-recorder.js';
import { runWithCallTrace, runWithTurnTrace } from '../voice-trace-context.js';

import type { VoiceSpanAttributes, VoiceSpanKind } from '../voice-span-recorder.js';

const ENABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'on' } as const;
const DISABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'off' } as const;

describe('voice-span-recorder', () => {
  describe('flag-off parity', () => {
    it('returns NOOP handle and records zero spans when flag is off', () => {
      const recorder = new VoiceSpanRecorder({ env: DISABLED_ENV });
      const handle = recorder.startSpan('llm_ttft');
      expect(handle.noop).toBe(true);
      expect(handle.end()).toBeNull();

      const recorded = recorder.recordSpan({
        kind: 'tts_ttfb',
        startTimeMs: 100,
        endTimeMs: 250,
      });
      expect(recorded).toBeNull();
      expect(recorder.getSpans()).toEqual([]);
      expect(recorder.getStats().totalRecorded).toBe(0);
    });
  });

  describe('span kinds, lifecycle, and context inheritance', () => {
    it('records all VoiceSpanKind stages and inherits active call/turn context', () => {
      let tick = 1000;
      const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV, nowMs: () => (tick += 25) });

      runWithCallTrace({ env: ENABLED_ENV, isCanary: true }, () => {
        runWithTurnTrace({ turnSeq: 3, env: ENABLED_ENV }, () => {
          for (const kind of VOICE_SPAN_KINDS) {
            const handle = recorder.startSpan(kind, {
              attributes: { platform: 'ios', persona: 'ferni', turnSeq: 3 },
            });
            expect(handle.noop).toBe(false);
            const finished = handle.end({ status: 'ok', attributes: { tokenCount: 42 } });
            expect(finished).not.toBeNull();
            expect(finished?.durationMs).toBe(25);
            expect(finished?.attributes.stage).toBe(kind);
            expect(finished?.attributes.isCanary).toBe(true);
            // Calling end() twice is a safe no-op
            expect(handle.end()).toBeNull();
          }
        });
      });

      const spans = recorder.getSpans();
      expect(spans).toHaveLength(VOICE_SPAN_KINDS.length);
      expect(spans.map((s) => s.kind)).toEqual([...VOICE_SPAN_KINDS]);
      const traceIds = new Set(spans.map((s) => s.traceId));
      expect(traceIds.size).toBe(1);
    });
  });

  describe('bounded ring buffer eviction', () => {
    it('caps active spans at MAX_ACTIVE_SPANS (2048) and evicts oldest deterministically', () => {
      expect(MAX_ACTIVE_SPANS).toBe(2048);
      const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV });
      const total = MAX_ACTIVE_SPANS + 52;

      for (let i = 0; i < total; i += 1) {
        recorder.recordSpan({
          kind: 'stt_final',
          startTimeMs: i * 10,
          endTimeMs: i * 10 + 5,
          attributes: { turnSeq: i },
        });
      }

      const stats = recorder.getStats();
      expect(stats.capacity).toBe(2048);
      expect(stats.activeCount).toBe(2048);
      expect(stats.totalRecorded).toBe(total);
      expect(stats.evictedCount).toBe(52);

      const spans = recorder.getSpans();
      expect(spans).toHaveLength(2048);
      expect(spans[0]?.attributes.turnSeq).toBe(52);
      expect(spans[spans.length - 1]?.attributes.turnSeq).toBe(total - 1);

      const drained = recorder.drainSpans(10);
      expect(drained).toHaveLength(10);
      expect(drained[0]?.attributes.turnSeq).toBe(52);
      expect(recorder.getStats().activeCount).toBe(2038);

      recorder.clear();
      expect(recorder.getStats().activeCount).toBe(0);
    });
  });

  describe('strict PII allowlist sanitization and zero-PII structured logging', () => {
    it('strips non-allowlisted keys and PII values while preserving valid allowlisted fields', () => {
      const validHash = '0123456789abcdef0123456789abcdef';
      const result = sanitizeSpanAttributes({
        platform: 'web',
        persona: 'maya-santos',
        model: 'gemini-3.5-flash',
        errorCode: 'timeout',
        sampledReason: 'slow_turn',
        userHash: validHash,
        sessionHash: `${validHash}${validHash}`,
        turnSeq: 4,
        audioFrameCount: 120,
        isPreemptive: true,
        // PII & forbidden keys that must be stripped:
        userTranscript: 'Sam Rivera',
        phone: '555-0199',
        email: 'sam@example.com',
        prompt: 'Tell me about Sam Rivera',
        replyText: 'Hi Sam Rivera',
        userId: 'uid_raw_12345',
      });

      expect(result.rejectedCount).toBe(6);
      const attrs: VoiceSpanAttributes = result.attributes;
      expect(attrs).toEqual({
        platform: 'web',
        persona: 'maya-santos',
        model: 'gemini-3.5-flash',
        errorCode: 'timeout',
        sampledReason: 'slow_turn',
        userHash: validHash,
        sessionHash: `${validHash}${validHash}`,
        turnSeq: 4,
        audioFrameCount: 120,
        isPreemptive: true,
      });
      expect(JSON.stringify(attrs)).not.toContain('Sam Rivera');
      expect(JSON.stringify(attrs)).not.toContain('555-0199');
      expect(JSON.stringify(attrs)).not.toContain('sam@example.com');
    });

    it('rejects PII smuggled into allowlisted enum, hash, or numeric keys', () => {
      const result = sanitizeSpanAttributes({
        platform: 'Sam Rivera',
        persona: 'sam@example.com',
        model: 'call 555-0199 now',
        errorCode: 'custom free text error',
        userHash: '555-0199',
        sessionHash: 'NOT_HEX_UPPERCASE_0123456789ABCDEF',
        durationMs: Number.NaN,
        tokenCount: Number.POSITIVE_INFINITY,
        isCanary: 'true',
      });

      expect(result.attributes).toEqual({});
      expect(result.rejectedCount).toBe(9);
    });

    it('emits >= 1 structured log line and leaks 0 PII canary tokens to stderr', () => {
      const lines: string[] = [];
      const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        lines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      });

      try {
        const recorder = new VoiceSpanRecorder({ env: ENABLED_ENV });
        const span = recorder.recordSpan({
          kind: 'llm_ttft' satisfies VoiceSpanKind,
          startTimeMs: 500,
          endTimeMs: 300, // negative duration triggers clamp warning too
          attributes: {
            userTranscript: 'Sam Rivera',
            phone: '555-0199',
            email: 'sam@example.com',
            persona: 'Sam Rivera',
            platform: 'web',
          },
        });

        expect(span).not.toBeNull();
        expect(span?.durationMs).toBe(0);
        expect(span?.durationClamped).toBe(true);
        expect(span?.attributes.platform).toBe('web');
        expect(span?.attributes.persona).toBeUndefined();

        const stats = recorder.getStats();
        expect(stats.rejectedAttributeCount).toBe(4);
        expect(stats.clampedDurationCount).toBe(1);

        expect(lines.length).toBeGreaterThanOrEqual(1);
        const combined = lines.join('\n');
        expect(combined).toContain('voice-span-recorder');
        expect(combined).not.toContain('Sam Rivera');
        expect(combined).not.toContain('555-0199');
        expect(combined).not.toContain('sam@example.com');
      } finally {
        writeSpy.mockRestore();
      }
    });
  });
});
