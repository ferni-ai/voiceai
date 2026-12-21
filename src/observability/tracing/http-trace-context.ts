/**
 * HTTP ingress W3C traceparent context wrapper and LiveKit metadata carrier.
 *
 * Bridges Browser / client HTTP requests into `AsyncLocalStorage` via
 * `runWithCallTrace` when `VOICE_DISTRIBUTED_TRACING` is on, echoes the active
 * `traceparent` response header, and attaches `traceparent` to LiveKit room
 * dispatch metadata so Browser → Cloud Run → LiveKit → STT/LLM/TTS share one
 * trace ID. Zero-allocation NOOP fast path when the flag is off.
 *
 * @module observability/tracing/http-trace-context
 */

import type http from 'node:http';
import type { Env } from '../../config/env-flag.js';
import {
  getActiveTraceparent,
  isVoiceTracingEnabled,
  runWithCallTrace,
} from './voice-trace-context.js';

function readIncomingTraceparent(headers: http.IncomingHttpHeaders): string | undefined {
  const raw = headers['traceparent'];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return undefined;
}

/**
 * Wrap an HTTP request handler in a W3C trace context when
 * `VOICE_DISTRIBUTED_TRACING` is on. Echoes the active `traceparent` header
 * on the HTTP response so browsers and callers can correlate end-to-end traces.
 */
export function runWithHttpTrace<T>(
  req: { headers: http.IncomingHttpHeaders },
  res: {
    setHeader: (name: string, value: string | number | readonly string[]) => unknown;
    headersSent: boolean;
  },
  fn: () => T,
  env: Env = process.env
): T {
  if (!isVoiceTracingEnabled(env)) {
    return fn();
  }

  const incomingTraceparent = readIncomingTraceparent(req.headers);
  return runWithCallTrace({ incomingTraceparent, env }, () => {
    const active = getActiveTraceparent(env);
    if (active && !res.headersSent) {
      res.setHeader('traceparent', active);
    }
    return fn();
  });
}

/**
 * Attach the active W3C `traceparent` (if tracing is enabled and a trace is
 * bound in AsyncLocalStorage) to a JSON-serializable LiveKit dispatch metadata
 * object without mutating the input.
 */
export function attachTraceparentToMetadata<T extends object>(
  metadata: T,
  env: Env = process.env
): T & { traceparent?: string } {
  if (!isVoiceTracingEnabled(env)) {
    return metadata;
  }
  const traceparent = getActiveTraceparent(env);
  if (!traceparent) {
    return metadata;
  }
  return { ...metadata, traceparent };
}
