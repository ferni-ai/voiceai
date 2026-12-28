/**
 * Non-blocking batched OTLP/HTTP JSON exporter targeting GCP Cloud Trace
 * (`https://telemetry.googleapis.com/v1/traces`). Synchronous enqueue, bounded queue, hard timeout.
 */
import { createLogger } from '../../utils/safe-logger.js';

import {
  DEFAULT_SLOW_TURN_MS,
  evaluateSampling,
  parseSampleRate,
  serializeOtlpTracePayload,
} from './otlp-serializer.js';
import { isVoiceTracingEnabled } from './voice-trace-context.js';

import type { AuthClient } from 'google-auth-library';
import type { Env } from '../../config/env-flag.js';
import type { QueuedSpan, SamplingConfig } from './otlp-serializer.js';
import type { VoiceSpan } from './voice-span-recorder.js';

export {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SLOW_TURN_MS,
  evaluateSampling,
  parseSampleRate,
  serializeOtlpTracePayload,
} from './otlp-serializer.js';
export type { OtlpExportPayload, QueuedSpan, SamplingConfig } from './otlp-serializer.js';

const log = createLogger({ module: 'otlp-exporter' });
export const DEFAULT_OTLP_ENDPOINT = 'https://telemetry.googleapis.com/v1/traces';
const TRACE_SCOPE = 'https://www.googleapis.com/auth/trace.append';

export interface ExportBatchResult {
  readonly exportedCount: number;
  readonly ok: boolean;
  readonly timedOut: boolean;
  readonly statusCode: number | undefined;
}

export interface OtlpExporterStats {
  readonly queuedCount: number;
  readonly inFlightCount: number;
  readonly exportedSpanCount: number;
  readonly droppedUnsampledCount: number;
  readonly droppedBackpressureCount: number;
  readonly failedBatchCount: number;
  readonly timedOutBatchCount: number;
}

export type OtlpFetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface OtlpTraceExporterOptions {
  readonly endpoint?: string;
  readonly serviceName?: string;
  readonly gcpProjectId?: string;
  readonly sampleRate?: number;
  readonly slowTurnThresholdMs?: number;
  readonly batchSize?: number;
  readonly maxQueueSize?: number;
  readonly flushIntervalMs?: number;
  readonly requestTimeoutMs?: number;
  readonly maxInFlight?: number;
  readonly env?: Env;
  readonly fetchImpl?: OtlpFetchFn;
  readonly getAuthToken?: () => Promise<string | undefined>;
}

export class OtlpTraceExporter {
  private readonly endpoint: string;
  private readonly serviceName: string;
  private readonly gcpProjectId: string | undefined;
  private readonly samplingConfig: SamplingConfig;
  private readonly batchSize: number;
  private readonly maxQueueSize: number;
  private readonly flushIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly maxInFlight: number;
  private readonly env: Env | undefined;
  private readonly fetchImpl: OtlpFetchFn;
  private readonly customGetAuthToken: (() => Promise<string | undefined>) | undefined;
  private readonly queue: QueuedSpan[] = [];
  private readonly inFlightPromises = new Set<Promise<ExportBatchResult>>();
  private authClientPromise: Promise<AuthClient> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private exportedSpanCount = 0;
  private droppedUnsampledCount = 0;
  private droppedBackpressureCount = 0;
  private failedBatchCount = 0;
  private timedOutBatchCount = 0;
  private consecutiveClientErrors = 0;
  private clientErrorBackoffUntilMs = 0;

  constructor(options: OtlpTraceExporterOptions = {}) {
    const resolvedEnv = options.env ?? process.env;
    this.endpoint = options.endpoint ?? DEFAULT_OTLP_ENDPOINT;
    this.serviceName = options.serviceName ?? 'ferni-voice-agent';
    this.gcpProjectId = options.gcpProjectId ?? resolvedEnv.GOOGLE_CLOUD_PROJECT;
    this.samplingConfig = {
      baselineRate: options.sampleRate ?? parseSampleRate(resolvedEnv.TRACE_SAMPLE_RATE),
      slowTurnThresholdMs: options.slowTurnThresholdMs ?? DEFAULT_SLOW_TURN_MS,
    };
    this.batchSize = Math.max(1, options.batchSize ?? 64);
    this.maxQueueSize = Math.max(1, options.maxQueueSize ?? 1024);
    this.flushIntervalMs = Math.max(10, options.flushIntervalMs ?? 5000);
    this.requestTimeoutMs = Math.max(10, options.requestTimeoutMs ?? 3000);
    this.maxInFlight = Math.max(1, options.maxInFlight ?? 2);
    this.env = options.env;
    this.fetchImpl = options.fetchImpl ?? (async (url, init) => fetch(url, init));
    this.customGetAuthToken = options.getAuthToken;
  }

  public enqueue(span: VoiceSpan): boolean {
    if (!isVoiceTracingEnabled(this.env)) return false;
    const decision = evaluateSampling(span, this.samplingConfig);
    if (!decision.sampled) {
      this.droppedUnsampledCount += 1;
      return false;
    }
    if (this.queue.length >= this.maxQueueSize) {
      this.droppedBackpressureCount += 1;
      if (this.droppedBackpressureCount === 1 || this.droppedBackpressureCount % 100 === 0) {
        log.warn(
          {
            queueDepth: this.queue.length,
            droppedBackpressureCount: this.droppedBackpressureCount,
          },
          'Dropped voice trace span due to OTLP export backpressure'
        );
      }
      return false;
    }
    this.queue.push({ span, sampledReason: decision.reason });
    if (this.queue.length >= this.batchSize) this.triggerBackgroundFlush();
    else this.scheduleFlush();
    return true;
  }

  public async flush(): Promise<ExportBatchResult> {
    this.clearFlushTimer();
    if (this.queue.length === 0) {
      return { exportedCount: 0, ok: true, timedOut: false, statusCode: undefined };
    }
    if (this.inFlightPromises.size >= this.maxInFlight) {
      this.droppedBackpressureCount += 1;
      log.warn(
        { inFlightCount: this.inFlightPromises.size, queueDepth: this.queue.length },
        'Skipped OTLP flush while in-flight limit reached'
      );
      return { exportedCount: 0, ok: false, timedOut: false, statusCode: undefined };
    }
    if (this.clientErrorBackoffUntilMs > Date.now()) {
      this.queue.splice(0, this.queue.length);
      return { exportedCount: 0, ok: false, timedOut: false, statusCode: undefined };
    }
    const task = this.sendBatch(this.queue.splice(0, this.batchSize));
    this.inFlightPromises.add(task);
    try {
      return await task;
    } finally {
      this.inFlightPromises.delete(task);
      if (this.queue.length > 0) this.scheduleFlush();
    }
  }

  public async shutdown(): Promise<void> {
    this.clearFlushTimer();
    if (this.queue.length > 0 && this.inFlightPromises.size < this.maxInFlight) await this.flush();
    if (this.inFlightPromises.size > 0) await Promise.allSettled([...this.inFlightPromises]);
  }

  public getStats(): OtlpExporterStats {
    return {
      queuedCount: this.queue.length,
      inFlightCount: this.inFlightPromises.size,
      exportedSpanCount: this.exportedSpanCount,
      droppedUnsampledCount: this.droppedUnsampledCount,
      droppedBackpressureCount: this.droppedBackpressureCount,
      failedBatchCount: this.failedBatchCount,
      timedOutBatchCount: this.timedOutBatchCount,
    };
  }

  private triggerBackgroundFlush(): void {
    if (this.inFlightPromises.size < this.maxInFlight) void this.flush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.triggerBackgroundFlush();
    }, this.flushIntervalMs);
    this.flushTimer.unref();
  }

  private clearFlushTimer(): void {
    if (this.flushTimer === null) return;
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }

  private async resolveAuthToken(): Promise<string | undefined> {
    if (this.customGetAuthToken !== undefined) return this.customGetAuthToken();
    this.authClientPromise ??= import('google-auth-library')
      .then(async ({ GoogleAuth }) => new GoogleAuth({ scopes: [TRACE_SCOPE] }).getClient())
      .catch((error: unknown) => {
        this.authClientPromise = null;
        throw error;
      });
    return (await (await this.authClientPromise).getAccessToken()).token ?? undefined;
  }

  private async postWithTimeout(headers: Record<string, string>, body: string): Promise<Response> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let didTimeout = false;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        didTimeout = true;
        controller.abort();
        reject(new Error('otlp_request_timeout'));
      }, this.requestTimeoutMs);
      timer.unref();
    });
    const req = this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
    void req.catch(() => undefined);
    try {
      return await Promise.race([req, timeoutPromise]);
    } catch (error: unknown) {
      if (didTimeout) throw new Error('otlp_request_timeout', { cause: error });
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async sendBatch(batch: readonly QueuedSpan[]): Promise<ExportBatchResult> {
    try {
      const token = await this.resolveAuthToken();
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (token !== undefined && token.length > 0) headers.authorization = `Bearer ${token}`;
      if (this.gcpProjectId !== undefined && this.gcpProjectId.length > 0) {
        headers['x-goog-user-project'] = this.gcpProjectId;
      }
      const response = await this.postWithTimeout(
        headers,
        JSON.stringify(serializeOtlpTracePayload(batch, this.serviceName, this.gcpProjectId))
      );
      if (!response.ok) {
        this.failedBatchCount += 1;
        let errorDetail: string | undefined;
        try {
          const text = await response.text();
          if (text.trim().length > 0) errorDetail = text.trim().slice(0, 240);
        } catch {
          // Ignore body read error
        }
        if (response.status === 400 || response.status === 401 || response.status === 403) {
          this.consecutiveClientErrors += 1;
          if (this.consecutiveClientErrors >= 3) {
            this.clientErrorBackoffUntilMs = Date.now() + 5 * 60_000;
          }
        }
        log.warn(
          { statusCode: response.status, batchSize: batch.length, errorDetail },
          'OTLP trace export non-OK'
        );
        return { exportedCount: 0, ok: false, timedOut: false, statusCode: response.status };
      }
      this.consecutiveClientErrors = 0;
      this.clientErrorBackoffUntilMs = 0;
      this.exportedSpanCount += batch.length;
      log.debug({ exportedCount: batch.length }, 'Exported OTLP voice trace batch');
      return {
        exportedCount: batch.length,
        ok: true,
        timedOut: false,
        statusCode: response.status,
      };
    } catch (error: unknown) {
      const timedOut = error instanceof Error && error.message === 'otlp_request_timeout';
      this.failedBatchCount += 1;
      if (timedOut) this.timedOutBatchCount += 1;
      log.warn(
        { batchSize: batch.length, timedOut, timeoutMs: this.requestTimeoutMs },
        timedOut ? 'OTLP trace export timed out' : 'OTLP trace export failed'
      );
      return { exportedCount: 0, ok: false, timedOut, statusCode: undefined };
    }
  }
}
