/**
 * Verifies automatic W3C traceId / spanId / GCP Cloud Logging trace header binding on
 * real safe-logger Pino JSON lines when `VOICE_DISTRIBUTED_TRACING=on`, byte-identical
 * zero-injection behavior when `off`, and zero leaked PII canary tokens.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getActiveVoiceTrace,
  runWithCallTrace,
  runWithTurnTrace,
} from '../../observability/tracing/voice-trace-context.js';
import { createLogger, safeLog } from '../safe-logger.js';

vi.unmock('../safe-logger.js');

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const PARENT_SPAN_ID = '00f067aa0ba902b7';
const TRACEPARENT = `00-${TRACE_ID}-${PARENT_SPAN_ID}-01`;
const GCP_TRACE_KEY = 'logging.googleapis.com/trace';
const PII_CANARIES = ['Sam Rivera', '555-0199', 'sam@example.com'] as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function captureJsonLines(): () => Array<Record<string, unknown>> {
  const chunks: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  });
  return () =>
    chunks
      .join('')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('safe-logger W3C trace binding (VOICE_DISTRIBUTED_TRACING)', () => {
  it('injects traceId, spanId, and GCP Cloud Logging trace header when enabled inside a trace', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'on');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'johnb-2025');
    const lines = captureJsonLines();
    const logger = createLogger({ module: 'trace-binding-test' });
    const child = logger.child({ component: 'pipeline' });

    let callSpanId = '';
    let turnSpanId = '';

    runWithCallTrace({ incomingTraceparent: TRACEPARENT }, () => {
      const callCtx = getActiveVoiceTrace();
      callSpanId = callCtx.rootSpanId;
      logger.info({ stage: 'livekit_ingest' }, 'call started');
      safeLog().info('bare message inside call trace');

      runWithTurnTrace({ turnSeq: 1 }, () => {
        const turnCtx = getActiveVoiceTrace();
        turnSpanId = turnCtx.turnSpanId ?? '';
        child.warn({ turn: 1 }, 'turn warning');
      });
    });

    const parsed = lines();
    expect(parsed).toHaveLength(3);

    expect(parsed[0]).toMatchObject({
      module: 'trace-binding-test',
      stage: 'livekit_ingest',
      traceId: TRACE_ID,
      spanId: callSpanId,
      [GCP_TRACE_KEY]: `projects/johnb-2025/traces/${TRACE_ID}`,
      msg: 'call started',
    });

    expect(parsed[1]).toMatchObject({
      traceId: TRACE_ID,
      spanId: callSpanId,
      [GCP_TRACE_KEY]: `projects/johnb-2025/traces/${TRACE_ID}`,
      msg: 'bare message inside call trace',
    });

    expect(parsed[2]).toMatchObject({
      module: 'trace-binding-test',
      component: 'pipeline',
      turn: 1,
      traceId: TRACE_ID,
      spanId: turnSpanId,
      [GCP_TRACE_KEY]: `projects/johnb-2025/traces/${TRACE_ID}`,
      msg: 'turn warning',
    });
    expect(turnSpanId).not.toBe(callSpanId);
  });

  it('omits GCP trace header when no GCP project ID is configured, keeping traceId and spanId', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'on');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', '');
    vi.stubEnv('GCLOUD_PROJECT', '');
    vi.stubEnv('GCP_PROJECT_ID', '');
    const lines = captureJsonLines();

    runWithCallTrace({ incomingTraceparent: TRACEPARENT }, () => {
      createLogger({ module: 'trace-no-project' }).info({ ok: true }, 'no gcp project');
    });

    const [entry] = lines();
    expect(entry).toBeDefined();
    expect(entry?.traceId).toBe(TRACE_ID);
    expect(entry?.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(entry).not.toHaveProperty(GCP_TRACE_KEY);
  });

  it('produces byte-identical zero-trace output when VOICE_DISTRIBUTED_TRACING is off', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'off');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'johnb-2025');
    vi.spyOn(Date, 'now').mockReturnValue(1_760_000_000_000);
    const logger = createLogger({ module: 'flag-off-parity' });

    const outsideChunks: string[] = [];
    const outsideSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      outsideChunks.push(String(chunk));
      return true;
    });
    logger.info({ latencyMs: 42 }, 'turn completed');
    outsideSpy.mockRestore();

    const insideChunks: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      insideChunks.push(String(chunk));
      return true;
    });
    runWithCallTrace({ incomingTraceparent: TRACEPARENT }, () => {
      runWithTurnTrace({ turnSeq: 2 }, () => {
        logger.info({ latencyMs: 42 }, 'turn completed');
      });
    });

    expect(insideChunks.join('')).toBe(outsideChunks.join(''));
    const [entry] = insideChunks.map((c) => JSON.parse(c) as Record<string, unknown>);
    expect(entry).not.toHaveProperty('traceId');
    expect(entry).not.toHaveProperty('spanId');
    expect(entry).not.toHaveProperty(GCP_TRACE_KEY);
  });

  it('injects no trace fields when enabled outside an active trace context', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'on');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'johnb-2025');
    const lines = captureJsonLines();

    createLogger({ module: 'outside-trace' }).info({ count: 3 }, 'idle log');

    const [entry] = lines();
    expect(entry).toMatchObject({ module: 'outside-trace', count: 3, msg: 'idle log' });
    expect(entry).not.toHaveProperty('traceId');
    expect(entry).not.toHaveProperty('spanId');
    expect(entry).not.toHaveProperty(GCP_TRACE_KEY);
  });

  it('logger-spy canary: rejects malformed PII-bearing project IDs and leaks 0 PII tokens', () => {
    vi.stubEnv('VOICE_DISTRIBUTED_TRACING', 'on');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'Sam Rivera sam@example.com 555-0199');
    vi.stubEnv('GCLOUD_PROJECT', '');
    vi.stubEnv('GCP_PROJECT_ID', '');
    const lines = captureJsonLines();

    runWithCallTrace({ incomingTraceparent: TRACEPARENT }, () => {
      createLogger({ module: 'pii-canary-test' }).info(
        { stage: 'llm_ttft', durationMs: 185 },
        'span completed'
      );
    });

    const parsed = lines();
    expect(parsed.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(parsed);
    for (const token of PII_CANARIES) {
      expect(serialized).not.toContain(token);
    }
    expect(parsed[0]).not.toHaveProperty(GCP_TRACE_KEY);
    expect(parsed[0]?.traceId).toBe(TRACE_ID);
  });
});
