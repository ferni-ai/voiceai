/**
 * Canary Metrics Export Job
 *
 * Reads a zero-PII synthetic voice canary probe report JSON and exports
 * `custom.googleapis.com/ferni/voice_canary/{pass,turn1_g2g_ms,barge_in_ms}`
 * gauges via `recordCanaryProbeMetric()` when `CANARY_METRICS_EXPORT=on`.
 *
 * @module jobs/canary-metrics-report
 */

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { createLogger } from '../utils/safe-logger.js';

type CloudMetricsModule = typeof import('../services/self-healing/cloud-metrics.js');
type CanarySample = Parameters<CloudMetricsModule['recordCanaryProbeMetric']>[0];

const log = createLogger({ module: 'CanaryMetricsReportJob' });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function firstFailReason(report: Record<string, unknown>): string {
  const infra = typeof report.infraErrorCode === 'string' ? report.infraErrorCode : null;
  if (infra && infra.length > 0) return infra;
  const codes = Array.isArray(report.failCodes) ? report.failCodes : [];
  const first = codes.find((item): item is string => typeof item === 'string' && item.length > 0);
  if (first) return first;
  return report.passed === true ? 'none' : 'other';
}

function extractCanaryMetricInput(raw: unknown): CanarySample | null {
  if (!isRecord(raw)) return null;
  const stages = isRecord(raw.stages) ? raw.stages : {};
  const teardownOk = stages.teardownOk !== false && (stages.teardownActiveCallsDelta ?? 0) === 0;
  const passed = raw.passed === true && teardownOk;
  return {
    env: typeof raw.env === 'string' ? raw.env : 'other',
    passed,
    failReason: passed ? 'none' : !teardownOk ? 'TEARDOWN_LEAK' : firstFailReason(raw),
    turn1G2gMs: finiteOrNull(stages.turn1GlassToGlassMs),
    bargeInMs: finiteOrNull(stages.bargeInStopMs),
    traceId: typeof raw.traceId === 'string' ? raw.traceId : undefined,
  };
}

export async function reportCanaryMetricsFromFile(
  reportPath: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<number> {
  const raw: unknown = JSON.parse(await readFile(reportPath, 'utf8'));
  const sample = extractCanaryMetricInput(raw);
  if (!sample) {
    log.warn({ reason: 'invalid_report_json' }, 'Skipping canary metric export');
    return 0;
  }
  const { configureMetrics, flushMetrics, recordCanaryProbeMetric, stopMetricsExport } =
    await import('../services/self-healing/cloud-metrics.js');
  const projectId = env.GCP_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
  configureMetrics({ enabled: true, projectId });
  stopMetricsExport();
  const count = recordCanaryProbeMetric(sample, env);
  if (count > 0) {
    await flushMetrics();
  }
  return count;
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  return typeof entry === 'string' && import.meta.url === pathToFileURL(entry).href;
}

if (isDirectExecution()) {
  const idx = process.argv.indexOf('--report');
  const reportPath = idx >= 0 ? process.argv[idx + 1] : undefined;
  if (!reportPath) {
    log.error('Missing required --report <path> argument');
    process.exitCode = 2;
  } else {
    void reportCanaryMetricsFromFile(reportPath).catch((err: unknown) => {
      log.error(
        { error: err instanceof Error ? err.name : 'unknown' },
        'Canary metric export failed'
      );
      process.exitCode = 1;
    });
  }
}
