/**
 * Zero-PII VoiceSpanRecorder with bounded ring-buffer eviction, compile-time and runtime
 * strict attribute allowlisting, and monotonic duration validation.
 */
import { createLogger } from '../../utils/safe-logger.js';

import { isValidSpanStatus, sanitizeSpanAttributes } from './span-attributes.js';
import {
  generateSpanId,
  generateTraceId,
  getActiveVoiceTrace,
  isValidSpanId,
  isValidTraceId,
  isVoiceTracingEnabled,
} from './voice-trace-context.js';

import type { Env } from '../../config/env-flag.js';
import type { VoiceSpanAttributes, VoiceSpanKind, VoiceSpanStatus } from './span-attributes.js';

export { VOICE_SPAN_KINDS, sanitizeSpanAttributes } from './span-attributes.js';
export type {
  VoiceSpanAttributes,
  VoiceSpanKind,
  VoiceSpanSampledReason,
} from './span-attributes.js';

const log = createLogger({ module: 'voice-span-recorder' });
export const MAX_ACTIVE_SPANS = 2048;

export interface VoiceSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | undefined;
  readonly kind: VoiceSpanKind;
  readonly status: VoiceSpanStatus;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly durationMs: number;
  readonly durationClamped: boolean;
  readonly attributes: Readonly<VoiceSpanAttributes>;
}

export interface RecordSpanInput {
  readonly kind: VoiceSpanKind;
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly status?: VoiceSpanStatus;
  readonly traceId?: string;
  readonly spanId?: string;
  readonly parentSpanId?: string;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export interface StartSpanOptions {
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly traceId?: string;
  readonly parentSpanId?: string;
}

export interface ActiveSpanHandle {
  readonly spanId: string;
  readonly traceId: string;
  readonly noop: boolean;
  readonly end: (options?: {
    readonly status?: VoiceSpanStatus;
    readonly attributes?: Readonly<Record<string, unknown>>;
  }) => VoiceSpan | null;
}

export interface VoiceSpanRecorderOptions {
  readonly maxSpans?: number;
  readonly env?: Env;
  readonly nowMs?: () => number;
}

export interface SpanRecorderStats {
  readonly activeCount: number;
  readonly capacity: number;
  readonly totalRecorded: number;
  readonly evictedCount: number;
  readonly rejectedAttributeCount: number;
  readonly clampedDurationCount: number;
}

const NOOP_SPAN_HANDLE: ActiveSpanHandle = Object.freeze({
  spanId: '',
  traceId: '',
  noop: true,
  end: () => null,
});

export class VoiceSpanRecorder {
  private readonly capacity: number;
  private readonly env: Env | undefined;
  private readonly nowMs: () => number;
  private readonly ring: Array<VoiceSpan | undefined>;
  private head = 0;
  private size = 0;
  private totalRecorded = 0;
  private evictedCount = 0;
  private rejectedAttributeCount = 0;
  private clampedDurationCount = 0;

  constructor(options: VoiceSpanRecorderOptions = {}) {
    const req = options.maxSpans ?? MAX_ACTIVE_SPANS;
    this.capacity = Number.isInteger(req) && req > 0 ? req : MAX_ACTIVE_SPANS;
    this.env = options.env;
    this.nowMs = options.nowMs ?? (() => performance.timeOrigin + performance.now());
    this.ring = new Array<VoiceSpan | undefined>(this.capacity);
  }

  public startSpan(kind: VoiceSpanKind, options?: StartSpanOptions): ActiveSpanHandle {
    if (!isVoiceTracingEnabled(this.env)) return NOOP_SPAN_HANDLE;
    const { traceId, parentSpanId } = this.resolveIds(options?.traceId, options?.parentSpanId);
    const spanId = generateSpanId();
    const startTimeMs = this.nowMs();
    let ended = false;
    return {
      spanId,
      traceId,
      noop: false,
      end: (endOpt) => {
        if (ended) return null;
        ended = true;
        const attributes =
          options?.attributes || endOpt?.attributes
            ? { ...options?.attributes, ...endOpt?.attributes }
            : undefined;
        return this.recordSpan({
          kind,
          startTimeMs,
          endTimeMs: this.nowMs(),
          status: endOpt?.status,
          traceId,
          spanId,
          parentSpanId,
          attributes,
        });
      },
    };
  }

  public recordSpan(input: RecordSpanInput): VoiceSpan | null {
    if (!isVoiceTracingEnabled(this.env)) return null;
    const { traceId, parentSpanId, isCanary } = this.resolveIds(input.traceId, input.parentSpanId);
    const spanId =
      input.spanId !== undefined && isValidSpanId(input.spanId) ? input.spanId : generateSpanId();
    const rawDuration = input.endTimeMs - input.startTimeMs;
    const durationClamped = !Number.isFinite(rawDuration) || rawDuration < 0;
    if (durationClamped) {
      this.clampedDurationCount += 1;
      log.warn({ spanKind: input.kind, clamped: true }, 'Clamped negative voice span duration');
    }
    const status: VoiceSpanStatus = isValidSpanStatus(input.status) ? input.status : 'ok';
    const sanitized = sanitizeSpanAttributes(input.attributes);
    if (sanitized.rejectedCount > 0) {
      this.rejectedAttributeCount += sanitized.rejectedCount;
      log.warn(
        { spanKind: input.kind, rejectedCount: sanitized.rejectedCount },
        'Stripped non-allowlisted span attributes'
      );
    }
    const span: VoiceSpan = Object.freeze({
      traceId,
      spanId,
      parentSpanId,
      kind: input.kind,
      status,
      startTimeMs: input.startTimeMs,
      endTimeMs: durationClamped ? input.startTimeMs : input.endTimeMs,
      durationMs: durationClamped ? 0 : rawDuration,
      durationClamped,
      attributes: Object.freeze({
        ...sanitized.attributes,
        stage: input.kind,
        status,
        ...(isCanary ? { isCanary: true } : {}),
        ...(durationClamped ? { durationClamped: true } : {}),
      }),
    });
    this.ring[(this.head + this.size) % this.capacity] = span;
    if (this.size === this.capacity) {
      this.head = (this.head + 1) % this.capacity;
      this.evictedCount += 1;
    } else {
      this.size += 1;
    }
    this.totalRecorded += 1;
    return span;
  }

  public getSpans(): VoiceSpan[] {
    const out: VoiceSpan[] = [];
    for (let i = 0; i < this.size; i += 1) {
      const span = this.ring[(this.head + i) % this.capacity];
      if (span !== undefined) out.push(span);
    }
    return out;
  }

  public drainSpans(limit = this.size): VoiceSpan[] {
    const count = Math.max(0, Math.min(limit, this.size));
    const out: VoiceSpan[] = [];
    for (let i = 0; i < count; i += 1) {
      const span = this.ring[this.head];
      this.ring[this.head] = undefined;
      this.head = (this.head + 1) % this.capacity;
      this.size -= 1;
      if (span !== undefined) out.push(span);
    }
    return out;
  }

  public getStats(): SpanRecorderStats {
    return {
      activeCount: this.size,
      capacity: this.capacity,
      totalRecorded: this.totalRecorded,
      evictedCount: this.evictedCount,
      rejectedAttributeCount: this.rejectedAttributeCount,
      clampedDurationCount: this.clampedDurationCount,
    };
  }

  public clear(): void {
    this.ring.fill(undefined);
    this.head = 0;
    this.size = 0;
  }

  private resolveIds(
    explicitTraceId: string | undefined,
    explicitParentId: string | undefined
  ): { traceId: string; parentSpanId: string | undefined; isCanary: boolean } {
    const active = getActiveVoiceTrace(this.env);
    const traceId =
      explicitTraceId !== undefined && isValidTraceId(explicitTraceId)
        ? explicitTraceId
        : !active.noop
          ? active.callTraceId
          : generateTraceId();
    const parentSpanId =
      explicitParentId !== undefined && isValidSpanId(explicitParentId)
        ? explicitParentId
        : !active.noop
          ? (active.turnSpanId ?? active.rootSpanId)
          : undefined;
    return { traceId, parentSpanId, isCanary: active.isCanary };
  }
}
