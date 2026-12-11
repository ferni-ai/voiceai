/**
 * W3C Trace Context (traceparent) parsing, generation, and AsyncLocalStorage binding
 * for voice calls and turns. Zero-allocation NOOP fast path when flag is off.
 *
 * @module observability/tracing/voice-trace-context
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

import { flagOn } from '../../config/env-flag.js';
import { registerLoggerTraceProvider } from '../../utils/logger-trace-context.js';

import type { Env } from '../../config/env-flag.js';

const W3C_VERSION = '00';
const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const SPAN_ID_HEX = /^[0-9a-f]{16}$/;
const TRACE_FLAGS_HEX = /^[0-9a-f]{2}$/;
const ALL_ZERO_TRACE_ID = '00000000000000000000000000000000';
const ALL_ZERO_SPAN_ID = '0000000000000000';
const MAX_ID_ATTEMPTS = 8;

export type InvalidTraceparentReason =
  | 'empty'
  | 'malformed_format'
  | 'unsupported_version'
  | 'invalid_trace_id'
  | 'invalid_span_id'
  | 'invalid_flags';

interface ParsedTraceparent {
  readonly valid: true;
  readonly version: '00';
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: string;
  readonly sampled: boolean;
}

interface InvalidTraceparent {
  readonly valid: false;
  readonly reason: InvalidTraceparentReason;
  readonly fallback: ParsedTraceparent;
}

export type TraceparentParseResult = ParsedTraceparent | InvalidTraceparent;

export interface VoiceTraceCtx {
  readonly callTraceId: string;
  readonly rootSpanId: string;
  readonly turnSpanId: string | undefined;
  readonly parentSpanId: string | undefined;
  readonly turnSeq: number | undefined;
  readonly sampled: boolean;
  readonly isCanary: boolean;
  readonly noop: boolean;
}

export interface TraceparentFields {
  readonly traceId: string;
  readonly spanId: string;
  readonly sampled?: boolean;
}

export interface StartCallTraceOptions {
  readonly incomingTraceparent?: string;
  readonly sampled?: boolean;
  readonly isCanary?: boolean;
  readonly env?: Env;
  readonly onInvalidTraceparent?: (reason: InvalidTraceparentReason) => void;
}

export interface StartTurnTraceOptions {
  readonly turnSeq: number;
  readonly sampled?: boolean;
  readonly isCanary?: boolean;
  readonly env?: Env;
}

export const NOOP_VOICE_TRACE_CTX: VoiceTraceCtx = Object.freeze({
  callTraceId: '',
  rootSpanId: '',
  turnSpanId: undefined,
  parentSpanId: undefined,
  turnSeq: undefined,
  sampled: false,
  isCanary: false,
  noop: true,
});

const traceStorage = new AsyncLocalStorage<VoiceTraceCtx>();

export function isVoiceTracingEnabled(env: Env = process.env): boolean {
  return flagOn('VOICE_DISTRIBUTED_TRACING', env);
}

export function isValidTraceId(id: string): boolean {
  return TRACE_ID_HEX.test(id) && id !== ALL_ZERO_TRACE_ID;
}

export function isValidSpanId(id: string): boolean {
  return SPAN_ID_HEX.test(id) && id !== ALL_ZERO_SPAN_ID;
}

function generateNonZeroHex(byteCount: number, allZero: string, fallback: string): string {
  for (let i = 0; i < MAX_ID_ATTEMPTS; i += 1) {
    const candidate = randomBytes(byteCount).toString('hex');
    if (candidate !== allZero) return candidate;
  }
  return fallback;
}

export const generateTraceId = (): string =>
  generateNonZeroHex(16, ALL_ZERO_TRACE_ID, '00000000000000000000000000000001');

export const generateSpanId = (): string =>
  generateNonZeroHex(8, ALL_ZERO_SPAN_ID, '0000000000000001');

export function formatTraceparent(fields: TraceparentFields): string {
  const traceId = isValidTraceId(fields.traceId) ? fields.traceId : generateTraceId();
  const spanId = isValidSpanId(fields.spanId) ? fields.spanId : generateSpanId();
  return `${W3C_VERSION}-${traceId}-${spanId}-${fields.sampled === true ? '01' : '00'}`;
}

function invalidResult(reason: InvalidTraceparentReason): InvalidTraceparent {
  const fallback: ParsedTraceparent = {
    valid: true,
    version: W3C_VERSION,
    traceId: generateTraceId(),
    spanId: generateSpanId(),
    traceFlags: '00',
    sampled: false,
  };
  return { valid: false, reason, fallback };
}

export function parseTraceparent(header: string | undefined): TraceparentParseResult {
  if (header === undefined || header.length === 0) return invalidResult('empty');
  const parts = header.trim().split('-');
  if (parts.length !== 4) return invalidResult('malformed_format');
  const [version, traceId, spanId, traceFlags] = parts;
  if (!version || !traceId || !spanId || !traceFlags) return invalidResult('malformed_format');
  if (version !== W3C_VERSION) return invalidResult('unsupported_version');
  if (!isValidTraceId(traceId)) return invalidResult('invalid_trace_id');
  if (!isValidSpanId(spanId)) return invalidResult('invalid_span_id');
  if (!TRACE_FLAGS_HEX.test(traceFlags)) return invalidResult('invalid_flags');
  const sampled = (Number.parseInt(traceFlags, 16) & 1) === 1;
  return { valid: true, version: W3C_VERSION, traceId, spanId, traceFlags, sampled };
}

export function getActiveVoiceTrace(env?: Env): VoiceTraceCtx {
  return isVoiceTracingEnabled(env)
    ? (traceStorage.getStore() ?? NOOP_VOICE_TRACE_CTX)
    : NOOP_VOICE_TRACE_CTX;
}

export function getActiveTraceparent(env?: Env): string | undefined {
  const ctx = getActiveVoiceTrace(env);
  if (ctx.noop) return undefined;
  return formatTraceparent({
    traceId: ctx.callTraceId,
    spanId: ctx.turnSpanId ?? ctx.rootSpanId,
    sampled: ctx.sampled,
  });
}

export function runWithCallTrace<T>(options: StartCallTraceOptions, fn: () => T): T {
  if (!isVoiceTracingEnabled(options.env)) return fn();
  let callTraceId = generateTraceId();
  let parentSpanId: string | undefined;
  let inheritedSampled = false;
  if (options.incomingTraceparent !== undefined) {
    const parsed = parseTraceparent(options.incomingTraceparent);
    if (parsed.valid) {
      ({ traceId: callTraceId, spanId: parentSpanId, sampled: inheritedSampled } = parsed);
    } else {
      options.onInvalidTraceparent?.(parsed.reason);
      callTraceId = parsed.fallback.traceId;
    }
  }
  const ctx: VoiceTraceCtx = {
    callTraceId,
    rootSpanId: generateSpanId(),
    turnSpanId: undefined,
    parentSpanId,
    turnSeq: undefined,
    sampled: options.sampled ?? inheritedSampled,
    isCanary: options.isCanary === true,
    noop: false,
  };
  return traceStorage.run(ctx, fn);
}

export function runWithTurnTrace<T>(options: StartTurnTraceOptions, fn: () => T): T {
  if (!isVoiceTracingEnabled(options.env)) return fn();
  const parent = traceStorage.getStore();
  const hasParent = parent !== undefined && !parent.noop;
  const ctx: VoiceTraceCtx = {
    callTraceId: hasParent ? parent.callTraceId : generateTraceId(),
    rootSpanId: hasParent ? parent.rootSpanId : generateSpanId(),
    turnSpanId: generateSpanId(),
    parentSpanId: hasParent ? (parent.turnSpanId ?? parent.rootSpanId) : undefined,
    turnSeq: options.turnSeq,
    sampled: options.sampled ?? parent?.sampled ?? false,
    isCanary: options.isCanary ?? parent?.isCanary ?? false,
    noop: false,
  };
  return traceStorage.run(ctx, fn);
}

registerLoggerTraceProvider(() => {
  const ctx = getActiveVoiceTrace();
  if (ctx.noop) return null;
  const spanId = ctx.turnSpanId ?? ctx.rootSpanId;
  if (!isValidTraceId(ctx.callTraceId) || !isValidSpanId(spanId)) return null;
  return { traceId: ctx.callTraceId, spanId };
});
