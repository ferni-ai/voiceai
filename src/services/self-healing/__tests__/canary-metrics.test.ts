/**
 * Unit tests for recordCanaryProbeMetric() in cloud-metrics.ts, CANARY_METRICS_EXPORT flag-off
 * parity, zero-PII logger spy, and ferni_events.canary_probe_runs BigQuery schema/allowlist.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface MockTimeSeriesRequest {
  name: string;
  timeSeries: Array<{
    metric: { type: string; labels: Record<string, string> };
    points: Array<{ value: { int64Value?: string; doubleValue?: number } }>;
  }>;
}

const logInfo = vi.hoisted(() => vi.fn());
const logDebug = vi.hoisted(() => vi.fn());
const logWarn = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
const createTimeSeries = vi.hoisted(() =>
  vi.fn<(req: MockTimeSeriesRequest) => Promise<void>>(async () => undefined)
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ debug: logDebug, info: logInfo, warn: logWarn, error: logError }),
  getLogger: () => ({ debug: logDebug, info: logInfo, warn: logWarn, error: logError }),
}));

vi.mock('@google-cloud/monitoring', () => ({
  MetricServiceClient: vi.fn(function (this: unknown) {
    return { createTimeSeries };
  }),
}));

import { FLAG_MANIFEST } from '../../../config/flag-manifest.js';
import { reportCanaryMetricsFromFile } from '../../../jobs/canary-metrics-report.js';
import { ERASABLE_TABLES } from '../../analytics/bq-erasure.js';
import { BQ_TABLES, buildRow } from '../../analytics/bq-events.js';
import { FIELD_VALUE, OTHER } from '../../analytics/bq-fields.js';
import {
  configureMetrics,
  flushMetrics,
  getBufferedMetricCount,
  recordCanaryProbeMetric,
  stopMetricsExport,
} from '../cloud-metrics.js';

const VALID_TRACE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('recordCanaryProbeMetric', () => {
  beforeEach(() => {
    configureMetrics({
      enabled: true,
      projectId: 'johnb-2025',
      metricPrefix: 'custom.googleapis.com/ferni',
    });
    stopMetricsExport();
    logInfo.mockClear();
    logDebug.mockClear();
    logWarn.mockClear();
    logError.mockClear();
    createTimeSeries.mockClear();
  });

  afterEach(async () => {
    configureMetrics({ enabled: false });
    await flushMetrics();
    stopMetricsExport();
  });

  it('registers CANARY_METRICS_EXPORT defaulting to off with byte-identical flag-off parity', async () => {
    expect(FLAG_MANIFEST.CANARY_METRICS_EXPORT.default).toBe('off');
    logInfo.mockClear();

    const unsetCount = recordCanaryProbeMetric(
      { env: 'prod', passed: true, turn1G2gMs: 700, bargeInMs: 180, traceId: VALID_TRACE },
      {}
    );
    const offCount = recordCanaryProbeMetric(
      { env: 'prod', passed: false, failReason: 'SILENT_OUTPUT', turn1G2gMs: 900, bargeInMs: 250 },
      { CANARY_METRICS_EXPORT: 'off' }
    );

    expect(unsetCount).toBe(0);
    expect(offCount).toBe(0);
    expect(getBufferedMetricCount()).toBe(0);
    expect(logInfo).not.toHaveBeenCalled();
    expect(logDebug).not.toHaveBeenCalled();

    await flushMetrics();
    expect(createTimeSeries).not.toHaveBeenCalled();
  });

  it('exports voice_canary/{pass,turn1_g2g_ms,barge_in_ms} gauges when CANARY_METRICS_EXPORT=on', async () => {
    logInfo.mockClear();
    const count = recordCanaryProbeMetric(
      {
        env: 'prod',
        passed: true,
        turn1G2gMs: 642.6,
        bargeInMs: 184.2,
        traceId: VALID_TRACE,
      },
      { CANARY_METRICS_EXPORT: 'on' }
    );

    expect(count).toBe(3);
    expect(getBufferedMetricCount()).toBe(3);
    expect(logInfo).toHaveBeenCalledTimes(1);
    expect(logInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'prod',
        passed: true,
        failReason: 'none',
        recordedCount: 3,
        traceId: VALID_TRACE,
      }),
      'Canary probe metrics recorded'
    );

    await flushMetrics();
    expect(createTimeSeries).toHaveBeenCalledTimes(1);
    const req = createTimeSeries.mock.calls[0]?.[0];
    expect(req).toBeDefined();
    expect(req?.name).toBe('projects/johnb-2025');
    expect(req?.timeSeries.map((ts) => ts.metric.type)).toEqual([
      'custom.googleapis.com/ferni/voice_canary/pass',
      'custom.googleapis.com/ferni/voice_canary/turn1_g2g_ms',
      'custom.googleapis.com/ferni/voice_canary/barge_in_ms',
    ]);
    expect(req?.timeSeries[0]?.metric.labels).toEqual({ env: 'prod', fail_reason: 'none' });
    expect(req?.timeSeries[0]?.points[0]?.value).toEqual({ int64Value: '1' });
    expect(req?.timeSeries[1]?.points[0]?.value).toEqual({ int64Value: '643' });
    expect(req?.timeSeries[2]?.points[0]?.value).toEqual({ int64Value: '184' });
  });

  it('omits latency gauges when missing or invalid and emits pass=0 on failure', async () => {
    logInfo.mockClear();
    const count = recordCanaryProbeMetric(
      {
        env: 'dev',
        passed: false,
        failReason: 'CONNECT_FAILED',
        turn1G2gMs: null,
        bargeInMs: Number.NaN,
      },
      { CANARY_METRICS_EXPORT: 'on' }
    );

    expect(count).toBe(1);
    await flushMetrics();
    const req = createTimeSeries.mock.calls[0]?.[0];
    expect(req?.timeSeries).toHaveLength(1);
    expect(req?.timeSeries[0]?.metric).toEqual({
      type: 'custom.googleapis.com/ferni/voice_canary/pass',
      labels: { env: 'dev', fail_reason: 'CONNECT_FAILED' },
    });
    expect(req?.timeSeries[0]?.points[0]?.value).toEqual({ int64Value: '0' });
  });

  it('zero-PII logger spy: collapses hostile PII inputs to other across logs and metric labels', async () => {
    logInfo.mockClear();
    const count = recordCanaryProbeMetric(
      {
        env: 'Sam Rivera',
        passed: false,
        failReason: 'call failed for sam@example.com 555-0199',
        turn1G2gMs: 500,
        bargeInMs: 150,
        traceId: 'Sam Rivera 555-0199 sam@example.com',
      },
      { CANARY_METRICS_EXPORT: 'on' }
    );

    expect(count).toBe(3);
    expect(logInfo.mock.calls.length).toBeGreaterThanOrEqual(1);
    await flushMetrics();

    const combined = JSON.stringify([
      logInfo.mock.calls,
      logDebug.mock.calls,
      logWarn.mock.calls,
      logError.mock.calls,
      createTimeSeries.mock.calls,
    ]);
    for (const canaryPii of ['Sam Rivera', '555-0199', 'sam@example.com']) {
      expect(combined).not.toContain(canaryPii);
    }
    expect(logInfo).toHaveBeenCalledWith(
      expect.objectContaining({ env: OTHER, failReason: OTHER, passed: false }),
      'Canary probe metrics recorded'
    );
  });
});

describe('BQ canary_probe_runs schema and privacy invariants', () => {
  it('excludes canary_probe_runs from ERASABLE_TABLES (no user_hash) and enforces allowlists', () => {
    expect('canary_probe_runs' in BQ_TABLES).toBe(true);
    expect('user_hash' in BQ_TABLES.canary_probe_runs).toBe(false);
    expect(ERASABLE_TABLES).not.toContain('canary_probe_runs');

    const built = buildRow(
      'canary_probe_runs',
      {
        trace_id: VALID_TRACE,
        agent_version: '2c12ea6f6886',
        passed: false,
        fail_reason: 'Sam Rivera sam@example.com',
        connect_ms: 120,
        dispatch_ms: 190,
        greeting_ms: 350,
        turn1_g2g_ms: 710,
        barge_in_stop_ms: 165,
        rms_dbfs: -19.5,
        clipping_ratio: 0.001,
        teardown_ok: true,
      },
      {},
      { DEPLOY_ENV: 'prod' }
    );
    expect('row' in built).toBe(true);
    if ('row' in built) {
      expect(built.row.env).toBe('prod');
      expect(built.row.fail_reason).toBe(OTHER);
      expect(built.row.trace_id).toBe(VALID_TRACE);
    }
    expect(FIELD_VALUE.fail_reason?.('SILENT_OUTPUT')).toBe('SILENT_OUTPUT');
    expect(FIELD_VALUE.fail_reason?.('CONNECT_FAILED')).toBe('CONNECT_FAILED');
    expect(FIELD_VALUE.fail_reason?.('unlisted-free-text')).toBe(OTHER);
    expect(FIELD_VALUE.env?.('staging-leak')).toBe(OTHER);
  });

  it('reportCanaryMetricsFromFile reads probe JSON, respects flag, and flags teardown leaks', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'canary-metrics-job-'));
    try {
      const reportPath = join(dir, 'report.json');
      await writeFile(
        reportPath,
        JSON.stringify({
          env: 'prod',
          traceId: VALID_TRACE,
          passed: true,
          failCodes: [],
          stages: {
            turn1GlassToGlassMs: 650,
            bargeInStopMs: 180,
            teardownOk: false,
            teardownActiveCallsDelta: 1,
          },
        }),
        'utf8'
      );

      expect(await reportCanaryMetricsFromFile(reportPath, { CANARY_METRICS_EXPORT: 'off' })).toBe(
        0
      );
      expect(createTimeSeries).not.toHaveBeenCalled();

      const exported = await reportCanaryMetricsFromFile(reportPath, {
        CANARY_METRICS_EXPORT: 'on',
        GCP_PROJECT_ID: 'johnb-2025',
      });
      expect(exported).toBe(3);
      expect(createTimeSeries).toHaveBeenCalledTimes(1);
      const req = createTimeSeries.mock.calls[0]?.[0];
      expect(req?.timeSeries[0]?.metric.labels).toEqual({
        env: 'prod',
        fail_reason: 'TEARDOWN_LEAK',
      });
      expect(req?.timeSeries[0]?.points[0]?.value).toEqual({ int64Value: '0' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
