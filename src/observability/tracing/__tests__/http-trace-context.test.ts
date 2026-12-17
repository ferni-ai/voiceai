import { describe, expect, it, vi } from 'vitest';
import { attachTraceparentToMetadata, runWithHttpTrace } from '../http-trace-context.js';
import { getActiveTraceparent, parseTraceparent } from '../voice-trace-context.js';

describe('http-trace-context', () => {
  it('is a zero-header NOOP when VOICE_DISTRIBUTED_TRACING is off', () => {
    const setHeader = vi.fn();
    const res = { setHeader, headersSent: false };
    const seen = runWithHttpTrace(
      { headers: { traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' } },
      res,
      () => ({
        active: getActiveTraceparent({}),
        meta: attachTraceparentToMetadata({ room: 'r1' }, {}),
      }),
      {}
    );

    expect(seen.active).toBeUndefined();
    expect(seen.meta).toEqual({ room: 'r1' });
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('inherits valid incoming traceparent, sets response header, and attaches to LiveKit metadata', () => {
    const env = { VOICE_DISTRIBUTED_TRACING: 'on' };
    const incoming = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const headers: Record<string, string> = {};
    const res = {
      headersSent: false,
      setHeader: (k: string, v: string | number | readonly string[]) => {
        headers[k] = String(v);
      },
    };

    const result = runWithHttpTrace(
      { headers: { traceparent: incoming } },
      res,
      () => attachTraceparentToMetadata({ userId: 'u-1', persona: 'ferni' }, env),
      env
    );

    expect(headers['traceparent']).toBeDefined();
    expect(result.traceparent).toBe(headers['traceparent']);
    const parsed = parseTraceparent(result.traceparent);
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
      expect(parsed.sampled).toBe(true);
    }
  });

  it('mints a fresh valid W3C traceparent when no incoming header is present', () => {
    const env = { VOICE_DISTRIBUTED_TRACING: 'on' };
    let headerVal: string | undefined;
    const res = {
      headersSent: false,
      setHeader: (_k: string, v: string | number | readonly string[]) => {
        headerVal = String(v);
      },
    };

    runWithHttpTrace({ headers: {} }, res, () => getActiveTraceparent(env), env);
    const parsed = parseTraceparent(headerVal);
    expect(parsed.valid).toBe(true);
  });
});
