import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../utils/safe-logger.js');

import { loadDefaultSloCatalog } from '../../../observability/slo/slo-catalog.js';
import { AlertIncidents } from '../../analytics/call-quality-incidents.js';
import { evaluateFleetSloBurn, getTraceWaterfall } from '../burn-rate-service.js';

import type { SloWindowSamples } from '../../../observability/slo/burn-rate-engine.js';
import type { SloId } from '../../../observability/slo/slo-catalog.js';
import type { ServiceMetrics } from '../../observability/cloud-run-metrics.js';
import type { BqQueryRunner } from '../burn-rate-bigquery.js';
import type { CloudRunMetricsReader } from '../burn-rate-sources.js';

const FIXED_NOW_MS = 1_796_900_000_000;
const FIVE_MIN_MS = 5 * 60 * 1000;

const HEALTHY_SAMPLES: SloWindowSamples = {
  '5m': { totalEvents: 1000, badEvents: 0 },
  '30m': { totalEvents: 5000, badEvents: 0 },
  '1h': { totalEvents: 10_000, badEvents: 0 },
  '6h': { totalEvents: 50_000, badEvents: 0 },
  '3d': { totalEvents: 250_000, badEvents: 0 },
  '30d': { totalEvents: 2_000_000, badEvents: 0 },
};

function makeAllHealthySources(): Record<SloId, () => Promise<SloWindowSamples>> {
  return {
    voice_turn_g2g_latency: async () => HEALTHY_SAMPLES,
    voice_call_completion: async () => HEALTHY_SAMPLES,
    tts_gateway_reliability: async () => HEALTHY_SAMPLES,
    llm_turn_reliability: async () => HEALTHY_SAMPLES,
    synthetic_canary_health: async () => ({
      '5m': { totalEvents: 2, badEvents: 0 },
      '30m': { totalEvents: 4, badEvents: 0 },
      '1h': { totalEvents: 8, badEvents: 0 },
      '6h': { totalEvents: 24, badEvents: 0 },
      '3d': { totalEvents: 144, badEvents: 0 },
      '30d': { totalEvents: 1440, badEvents: 0 },
    }),
    ui_api_availability: async () => HEALTHY_SAMPLES,
  };
}

function makeHealthyBqRow(): ReadonlyArray<string | null> {
  return ['1000', '0', '5000', '0', '10000', '0', '50000', '0', '250000', '0', '2000000', '0'];
}

function makeHealthyCloudRunMetrics(): ServiceMetrics {
  return {
    latencyMs: { p50: 45, p95: 180, p99: 320 },
    errorRate: 0,
    requestCount: 10_000,
    instances: 2,
    missing: {},
  };
}

describe('burn-rate-service', () => {
  it('guarantees byte-identical NOOP parity when SRE_BURN_RATE_ALERTS is off or unset', async () => {
    const spySource = vi.fn(async () => {
      throw new Error('must not be called while flag is off');
    });
    const escalate = vi.fn(() => true);

    const offReport = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'off' },
      nowMs: FIXED_NOW_MS,
      sources: { voice_turn_g2g_latency: spySource },
      escalate,
    });
    const unsetReport = await evaluateFleetSloBurn({
      env: {},
      nowMs: FIXED_NOW_MS,
      sources: makeAllHealthySources(),
      escalate,
    });

    expect(offReport.enabled).toBe(false);
    expect(offReport.status).toBe('disabled');
    expect(offReport.slos).toEqual([]);
    expect(offReport.breaches).toEqual([]);
    expect(offReport.unavailableSlos).toEqual([]);
    expect(offReport.escalations).toEqual([]);
    expect(JSON.stringify(offReport)).toBe(JSON.stringify(unsetReport));
    expect(spySource).not.toHaveBeenCalled();
    expect(escalate).not.toHaveBeenCalled();
  });

  it('evaluates all 6 production SLIs via default BigQuery and Cloud Run fetchers when healthy', async () => {
    const runBqQuery = vi.fn<BqQueryRunner>(async () => [makeHealthyBqRow()]);
    const readCloudRun = vi.fn<CloudRunMetricsReader>(async () => makeHealthyCloudRunMetrics());
    const escalate = vi.fn(() => true);

    const report = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS,
      runBqQuery,
      readCloudRun,
      incidents: new AlertIncidents(),
      escalate,
    });

    expect(report.enabled).toBe(true);
    expect(report.status).toBe('ok');
    expect(report.highestSeverity).toBeNull();
    expect(report.breaches).toEqual([]);
    expect(report.unavailableSlos).toEqual([]);
    expect(report.slos).toHaveLength(6);
    expect(report.slos.map((s) => s.sloId)).toEqual(loadDefaultSloCatalog().slos.map((s) => s.id));
    expect(report.slos.every((s) => s.status === 'ok')).toBe(true);
    expect(runBqQuery).toHaveBeenCalledTimes(5);
    expect(readCloudRun).toHaveBeenCalledTimes(5);
    expect(escalate).not.toHaveBeenCalled();
  });

  it('fails loud with data_unavailable on BigQuery or Cloud Monitoring query failure (never fakes 0% burn)', async () => {
    const readCloudRun = vi.fn<CloudRunMetricsReader>(async () => ({
      latencyMs: { p50: null, p95: null, p99: null },
      errorRate: null,
      requestCount: null,
      instances: null,
      missing: {
        requestCount: 'unavailable: Cloud Monitoring did not answer within 8s',
        errorRate: 'unavailable: Cloud Monitoring did not answer within 8s',
      },
    }));
    const runBqQuery = vi.fn<BqQueryRunner>(async (sql) => {
      if (sql.includes('voice_trace_spans')) {
        throw Object.assign(new Error('backend 503'), { status: 503 });
      }
      return [makeHealthyBqRow()];
    });
    const escalate = vi.fn(() => true);

    const report = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS,
      runBqQuery,
      readCloudRun,
      incidents: new AlertIncidents(),
      escalate,
    });

    expect(report.status).toBe('data_unavailable');
    expect(report.unavailableSlos).toEqual(['voice_turn_g2g_latency', 'ui_api_availability']);

    const g2g = report.slos.find((s) => s.sloId === 'voice_turn_g2g_latency');
    const uiApi = report.slos.find((s) => s.sloId === 'ui_api_availability');
    expect(g2g?.status).toBe('data_unavailable');
    expect(g2g?.remainingBudgetPercent).toBeNull();
    expect(g2g?.reason).toBe('source_http_503');
    expect(uiApi?.status).toBe('data_unavailable');
    expect(uiApi?.remainingBudgetPercent).toBeNull();
    expect(uiApi?.reason).toBe('cloud_monitoring_unavailable');
    expect(escalate).toHaveBeenCalledTimes(2);
  });

  it('distinguishes legitimate zero-traffic Cloud Run no-data from data_unavailable', async () => {
    const readCloudRun = vi.fn<CloudRunMetricsReader>(async () => ({
      latencyMs: { p50: null, p95: null, p99: null },
      errorRate: null,
      requestCount: null,
      instances: 0,
      missing: { requestCount: 'no data: Cloud Run had 0 requests in window' },
    }));
    const runBqQuery = vi.fn<BqQueryRunner>(async () => [makeHealthyBqRow()]);

    const report = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS,
      runBqQuery,
      readCloudRun,
      incidents: new AlertIncidents(),
      escalate: vi.fn(() => true),
    });

    expect(report.status).toBe('ok');
    const uiApi = report.slos.find((s) => s.sloId === 'ui_api_availability');
    expect(uiApi?.status).toBe('ok');
    expect(uiApi?.rules.find((r) => r.ruleId === 'fast_burn')?.suppressedReason).toBe(
      'zero_denominator'
    );
  });

  it('deduplicates repeated 5-minute breach alerts through AlertIncidents and re-alerts after recovery', async () => {
    const incidents = new AlertIncidents();
    const escalate = vi.fn(() => true);
    const breachingSources = {
      ...makeAllHealthySources(),
      tts_gateway_reliability: async (): Promise<SloWindowSamples> => ({
        '5m': { totalEvents: 1000, badEvents: 100 }, // 20x burn on 0.005 budget
        '1h': { totalEvents: 5000, badEvents: 500 },
      }),
    };

    // Cycle 1 (T0): breach opens incident and escalates once
    const run1 = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS,
      sources: breachingSources,
      incidents,
      escalate,
    });
    expect(run1.status).toBe('breached');
    expect(run1.highestSeverity).toBe('page');
    expect(escalate).toHaveBeenCalledTimes(1);
    expect(run1.escalations[0]?.escalated).toBe(true);

    // Cycle 2 (T0 + 5m): same ongoing breach must be deduplicated
    const run2 = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS + FIVE_MIN_MS,
      sources: breachingSources,
      incidents,
      escalate,
    });
    expect(run2.status).toBe('breached');
    expect(escalate).toHaveBeenCalledTimes(1);
    expect(run2.escalations[0]?.escalated).toBe(false);

    // Cycle 3 (T0 + 10m): still deduplicated
    await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS + 2 * FIVE_MIN_MS,
      sources: breachingSources,
      incidents,
      escalate,
    });
    expect(escalate).toHaveBeenCalledTimes(1);

    // Cycle 4 (T0 + 15m): breach clears -> incident closes
    const recovered = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS + 3 * FIVE_MIN_MS,
      sources: makeAllHealthySources(),
      incidents,
      escalate,
    });
    expect(recovered.status).toBe('ok');
    expect(escalate).toHaveBeenCalledTimes(1);

    // Cycle 5 (T0 + 25m): fresh breach after recovery & cooldown escalates again
    const run5 = await evaluateFleetSloBurn({
      env: { SRE_BURN_RATE_ALERTS: 'on' },
      nowMs: FIXED_NOW_MS + 5 * FIVE_MIN_MS,
      sources: breachingSources,
      incidents,
      escalate,
    });
    expect(run5.status).toBe('breached');
    expect(escalate).toHaveBeenCalledTimes(2);
    expect(run5.escalations[0]?.escalated).toBe(true);
  });

  it('returns all 7 voice pipeline hops for trace waterfall and fails loud on query error', async () => {
    const waterfallRow =
      '420,18,32,55,9,16,24,110,210,340,140,260,410,240,480,710,120,230,340,22,41,68,680,1280,1940'.split(
        ','
      );
    const runBqQuery = vi.fn<BqQueryRunner>(async () => [waterfallRow]);

    const ok = await getTraceWaterfall({
      windowMinutes: 60,
      nowMs: FIXED_NOW_MS,
      runBqQuery,
    });
    expect(ok.status).toBe('ok');
    expect(ok.windowMinutes).toBe(60);
    expect(ok.sampleCount).toBe(420);
    expect(ok.hops.map((h) => h.hop)).toEqual([
      'client_uplink',
      'rust_dsp',
      'vad_eot',
      'stt',
      'llm_ttft',
      'tts_ttfb',
      'client_playout',
      'glass_to_glass',
    ]);
    expect(ok.hops[7]).toEqual({ hop: 'glass_to_glass', p50Ms: 680, p95Ms: 1280, p99Ms: 1940 });

    const failing = await getTraceWaterfall({
      windowMinutes: 60,
      nowMs: FIXED_NOW_MS,
      runBqQuery: async () => {
        throw new Error('connection refused');
      },
    });
    expect(failing.status).toBe('data_unavailable');
    expect(failing.sampleCount).toBeNull();
    expect(failing.hops).toEqual([]);
    expect(failing.reason).toBe('source_query_failed');
  });

  it('emits structured logs with strictly zero PII even when error messages or inputs contain PII', async () => {
    const piiTokens = ['Sam Rivera', 'sam@example.com', '555-0199'];
    const stderrChunks: string[] = [];
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    });
    const escalate = vi.fn<
      (key: string, summary: string, details?: Record<string, unknown>, now?: number) => boolean
    >(() => true);

    try {
      const report = await evaluateFleetSloBurn({
        env: { SRE_BURN_RATE_ALERTS: 'on' },
        nowMs: FIXED_NOW_MS,
        incidents: new AlertIncidents(),
        escalate,
        sources: {
          ...makeAllHealthySources(),
          voice_call_completion: async () => {
            throw new Error(
              `Query failed near caller ${piiTokens[0]} <${piiTokens[1]}> tel:${piiTokens[2]}`
            );
          },
          synthetic_canary_health: async () => ({
            '5m': { totalEvents: 1, badEvents: 1 },
            '1h': { totalEvents: 2, badEvents: 1 },
          }),
        },
      });

      const allowedDetailKeys = new Set(
        'sloId sliType ruleId severity shortWindow longWindow shortBurnRate longBurnRate remainingBudgetPercent source status reason'.split(
          ' '
        )
      );
      const allowedReportKeys =
        'breaches catalogVersion enabled escalations evaluatedAtIso highestSeverity slos status unavailableSlos'.split(
          ' '
        );
      const allowedSliKeys =
        'breaches errorBudget evaluatedAtIso highestSeverity reason remainingBudgetPercent rules sliType sloId source status target title'.split(
          ' '
        );

      expect(Object.keys(report).sort()).toEqual(allowedReportKeys);
      for (const entry of report.slos) {
        expect(Object.keys(entry).sort()).toEqual(allowedSliKeys);
      }
      expect(escalate.mock.calls.length).toBeGreaterThanOrEqual(2);
      for (const [, , details] of escalate.mock.calls) {
        expect(details).toBeDefined();
        for (const key of Object.keys(details ?? {})) {
          expect(allowedDetailKeys.has(key)).toBe(true);
        }
      }

      const serializedReport = JSON.stringify(report);
      const serializedEscalations = JSON.stringify(escalate.mock.calls);
      const serializedLogs = stderrChunks.join('\n');

      expect(serializedLogs.length).toBeGreaterThan(0);
      expect(serializedLogs).toContain('sre-burn-rate-service');

      for (const payload of [serializedReport, serializedEscalations, serializedLogs]) {
        expect(payload).not.toMatch(/@/);
        expect(payload).not.toMatch(/\+\d{10,15}/);
        for (const token of piiTokens) {
          expect(payload).not.toContain(token);
        }
      }
    } finally {
      writeSpy.mockRestore();
    }
  });
});
