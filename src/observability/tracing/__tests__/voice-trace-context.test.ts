import { setTimeout as sleep } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import {
  NOOP_VOICE_TRACE_CTX,
  formatTraceparent,
  generateSpanId,
  generateTraceId,
  getActiveTraceparent,
  getActiveVoiceTrace,
  isValidSpanId,
  isValidTraceId,
  isVoiceTracingEnabled,
  parseTraceparent,
  runWithCallTrace,
  runWithTurnTrace,
} from '../voice-trace-context.js';

import type { InvalidTraceparentReason, TraceparentParseResult } from '../voice-trace-context.js';

const ENABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'on' } as const;
const DISABLED_ENV = { VOICE_DISTRIBUTED_TRACING: 'off' } as const;

describe('voice-trace-context', () => {
  describe('flag-off zero-overhead parity', () => {
    it('returns NOOP context and skips AsyncLocalStorage when flag is off', () => {
      expect(isVoiceTracingEnabled(DISABLED_ENV)).toBe(false);
      expect(isVoiceTracingEnabled({})).toBe(false);
      expect(getActiveVoiceTrace(DISABLED_ENV)).toBe(NOOP_VOICE_TRACE_CTX);
      expect(getActiveTraceparent(DISABLED_ENV)).toBeUndefined();

      const observed = runWithCallTrace({ env: DISABLED_ENV, sampled: true, isCanary: true }, () =>
        runWithTurnTrace({ turnSeq: 1, env: DISABLED_ENV }, () => ({
          ctx: getActiveVoiceTrace(DISABLED_ENV),
          header: getActiveTraceparent(DISABLED_ENV),
        }))
      );

      expect(observed.ctx).toBe(NOOP_VOICE_TRACE_CTX);
      expect(observed.ctx.noop).toBe(true);
      expect(observed.header).toBeUndefined();
    });
  });

  describe('W3C traceparent generation and validation', () => {
    it('generates valid lowercase hex non-zero traceId and spanId', () => {
      for (let i = 0; i < 20; i += 1) {
        const traceId = generateTraceId();
        const spanId = generateSpanId();
        expect(isValidTraceId(traceId)).toBe(true);
        expect(isValidSpanId(spanId)).toBe(true);
        const header = formatTraceparent({ traceId, spanId, sampled: i % 2 === 0 });
        const parsed = parseTraceparent(header);
        expect(parsed.valid).toBe(true);
        if (parsed.valid) {
          expect(parsed.version).toBe('00');
          expect(parsed.traceId).toBe(traceId);
          expect(parsed.spanId).toBe(spanId);
          expect(parsed.sampled).toBe(i % 2 === 0);
        }
      }
    });

    it('parses valid W3C traceparent headers with sampled and unsampled flags', () => {
      const sampled = parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
      expect(sampled.valid).toBe(true);
      if (sampled.valid) {
        expect(sampled.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
        expect(sampled.spanId).toBe('00f067aa0ba902b7');
        expect(sampled.traceFlags).toBe('01');
        expect(sampled.sampled).toBe(true);
      }

      const unsampled = parseTraceparent(
        '  00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00  '
      );
      expect(unsampled.valid).toBe(true);
      if (unsampled.valid) {
        expect(unsampled.sampled).toBe(false);
      }
    });

    it.each<[string | undefined, InvalidTraceparentReason]>([
      [undefined, 'empty'],
      ['', 'empty'],
      ['not-a-header', 'malformed_format'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7', 'malformed_format'],
      ['01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01', 'unsupported_version'],
      ['ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01', 'unsupported_version'],
      ['00-00000000000000000000000000000000-00f067aa0ba902b7-01', 'invalid_trace_id'],
      ['00-4BF92F3577B34DA6A3CE929D0E0E4736-00f067aa0ba902b7-01', 'invalid_trace_id'],
      ['00-4bf92f3577b34da6a3ce929d0e0e473-00f067aa0ba902b7-01', 'invalid_trace_id'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01', 'invalid_span_id'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-00F067AA0BA902B7-01', 'invalid_span_id'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b-01', 'invalid_span_id'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-0G', 'invalid_flags'],
      ['00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-1', 'invalid_flags'],
    ])('rejects malformed traceparent %s with reason %s and safe fallback', (header, reason) => {
      const result: TraceparentParseResult = parseTraceparent(header);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toBe(reason);
        expect(isValidTraceId(result.fallback.traceId)).toBe(true);
        expect(isValidSpanId(result.fallback.spanId)).toBe(true);
        expect(result.fallback.version).toBe('00');
      }
    });

    it('replaces invalid ids cleanly in formatTraceparent', () => {
      const formatted = formatTraceparent({
        traceId: '00000000000000000000000000000000',
        spanId: 'INVALID',
        sampled: true,
      });
      const parsed = parseTraceparent(formatted);
      expect(parsed.valid).toBe(true);
      if (parsed.valid) {
        expect(parsed.sampled).toBe(true);
      }
    });
  });

  describe('AsyncLocalStorage call and nested turn isolation', () => {
    it('propagates incoming valid traceparent and isolates nested turns', async () => {
      const incoming = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

      await runWithCallTrace(
        { env: ENABLED_ENV, incomingTraceparent: incoming, isCanary: true },
        async () => {
          const callCtx = getActiveVoiceTrace(ENABLED_ENV);
          expect(callCtx.noop).toBe(false);
          expect(callCtx.callTraceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
          expect(callCtx.parentSpanId).toBe('00f067aa0ba902b7');
          expect(callCtx.sampled).toBe(true);
          expect(callCtx.isCanary).toBe(true);

          const [turn1, turn2] = await Promise.all([
            runWithTurnTrace({ turnSeq: 1, env: ENABLED_ENV }, async () => {
              await sleep(15);
              return {
                ctx: getActiveVoiceTrace(ENABLED_ENV),
                header: getActiveTraceparent(ENABLED_ENV),
              };
            }),
            runWithTurnTrace({ turnSeq: 2, env: ENABLED_ENV }, async () => {
              await sleep(5);
              return {
                ctx: getActiveVoiceTrace(ENABLED_ENV),
                header: getActiveTraceparent(ENABLED_ENV),
              };
            }),
          ]);

          expect(turn1.ctx.callTraceId).toBe(callCtx.callTraceId);
          expect(turn2.ctx.callTraceId).toBe(callCtx.callTraceId);
          expect(turn1.ctx.turnSeq).toBe(1);
          expect(turn2.ctx.turnSeq).toBe(2);
          expect(turn1.ctx.turnSpanId).not.toBe(turn2.ctx.turnSpanId);
          expect(turn1.ctx.parentSpanId).toBe(callCtx.rootSpanId);
          expect(turn2.ctx.parentSpanId).toBe(callCtx.rootSpanId);
          expect(turn1.header).toContain(turn1.ctx.turnSpanId);
          expect(turn2.header).toContain(turn2.ctx.turnSpanId);

          // Restores outer call context after turns settle
          expect(getActiveVoiceTrace(ENABLED_ENV).turnSpanId).toBeUndefined();
        }
      );

      expect(getActiveVoiceTrace(ENABLED_ENV)).toBe(NOOP_VOICE_TRACE_CTX);
    });

    it('falls back safely and signals invalid incoming traceparent', () => {
      const onInvalid = vi.fn();
      runWithCallTrace(
        {
          env: ENABLED_ENV,
          incomingTraceparent: '00-00000000000000000000000000000000-00f067aa0ba902b7-01',
          onInvalidTraceparent: onInvalid,
        },
        () => {
          const ctx = getActiveVoiceTrace(ENABLED_ENV);
          expect(ctx.noop).toBe(false);
          expect(isValidTraceId(ctx.callTraceId)).toBe(true);
          expect(ctx.parentSpanId).toBeUndefined();
        }
      );
      expect(onInvalid).toHaveBeenCalledWith('invalid_trace_id');
    });

    it('isolates concurrent calls cleanly without cross-talk', async () => {
      const [callA, callB] = await Promise.all([
        runWithCallTrace({ env: ENABLED_ENV }, async () => {
          const before = getActiveVoiceTrace(ENABLED_ENV).callTraceId;
          await sleep(10);
          const after = getActiveVoiceTrace(ENABLED_ENV).callTraceId;
          return { before, after };
        }),
        runWithCallTrace({ env: ENABLED_ENV }, async () => {
          const before = getActiveVoiceTrace(ENABLED_ENV).callTraceId;
          await sleep(5);
          const after = getActiveVoiceTrace(ENABLED_ENV).callTraceId;
          return { before, after };
        }),
      ]);

      expect(callA.before).toBe(callA.after);
      expect(callB.before).toBe(callB.after);
      expect(callA.before).not.toBe(callB.before);
    });
  });
});
