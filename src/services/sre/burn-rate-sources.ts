/**
 * Production data-source fetchers for the 6-SLI burn-rate service and the
 * Glass-to-Glass voice trace waterfall.
 *
 * Queries BigQuery (`ferni_events.*`) and Cloud Monitoring (`readCloudRunMetrics`).
 * Failures throw `SourceUnavailableError` so callers fail loud (`'data_unavailable'`).
 *
 * @module services/sre/burn-rate-sources
 */
import { WINDOW_MINUTES } from '../../observability/slo/slo-catalog.js';
import { readCloudRunMetrics } from '../observability/cloud-run-metrics.js';

import {
  SourceUnavailableError,
  assertValidProjectId,
  createBigQueryRunner,
  parseNonNegInt,
  parseOptionalMetric,
} from './burn-rate-bigquery.js';

import type { SloWindowSamples, WindowSample } from '../../observability/slo/burn-rate-engine.js';
import type { SloId, SloTarget, WindowKey } from '../../observability/slo/slo-catalog.js';
import type { ServiceMetrics } from '../observability/cloud-run-metrics.js';
import type { BqQueryParam, BqQueryRunner, BqRowCells } from './burn-rate-bigquery.js';

const DEFAULT_PROJECT_ID = 'johnb-2025';
const DEFAULT_UI_SERVICE = 'john-bogle-ui';
const DEFAULT_TIMEOUT_MS = 10_000;

const BQ_WINDOWS: readonly WindowKey[] = ['5m', '30m', '1h', '6h', '3d', '30d'];
const CLOUD_RUN_WINDOWS: readonly WindowKey[] = ['5m', '30m', '1h', '6h', '3d'];
const WATERFALL_HOPS = [
  'client_uplink',
  'rust_dsp',
  'vad_eot',
  'stt',
  'llm_ttft',
  'tts_ttfb',
  'client_playout',
] as const;

type WaterfallHop = (typeof WATERFALL_HOPS)[number];

export interface HopPercentiles {
  readonly hop: WaterfallHop | 'glass_to_glass';
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly p99Ms: number | null;
}

export type CloudRunMetricsReader = (options: {
  projectId: string;
  service: string;
  windowMinutes?: number;
  timeoutMs?: number;
}) => Promise<ServiceMetrics>;

type SloSampleFetcher = (slo: SloTarget) => Promise<SloWindowSamples>;
export type SloSampleSourceMap = Readonly<Record<SloId, SloSampleFetcher>>;

const HOP_COLUMNS: Readonly<Record<WaterfallHop | 'glass_to_glass', string>> = {
  client_uplink: 'client_uplink_ms',
  rust_dsp: 'rust_dsp_ms',
  vad_eot: 'vad_eot_ms',
  stt: 'stt_ms',
  llm_ttft: 'llm_ttft_ms',
  tts_ttfb: 'tts_ttfb_ms',
  client_playout: 'client_playout_ms',
  glass_to_glass: 'g2g_ms',
};

function buildWindowSelectSql(
  tableFqn: string,
  extraWhere: string,
  totalCond: string,
  badCond: string
): string {
  const cols = BQ_WINDOWS.flatMap((key) => {
    const inWin = `event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL ${WINDOW_MINUTES[key]} MINUTE)`;
    return [
      `COUNTIF(${inWin} AND (${totalCond}))`,
      `COUNTIF(${inWin} AND (${totalCond}) AND (${badCond}))`,
    ];
  }).join(', ');
  return `SELECT ${cols} FROM \`${tableFqn}\` WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL ${WINDOW_MINUTES['30d']} MINUTE)${extraWhere}`;
}

function parseWindowRow(rows: readonly BqRowCells[]): SloWindowSamples {
  const first = rows[0];
  if (first === undefined || first.length < BQ_WINDOWS.length * 2) {
    throw new SourceUnavailableError('bigquery_empty_aggregate');
  }
  const result: Partial<Record<WindowKey, WindowSample>> = {};
  for (let i = 0; i < BQ_WINDOWS.length; i += 1) {
    const key = BQ_WINDOWS[i];
    if (!key) continue;
    const totalEvents = parseNonNegInt(first[i * 2]);
    const badEvents = Math.min(totalEvents, parseNonNegInt(first[i * 2 + 1]));
    result[key] = { totalEvents, badEvents };
  }
  return result;
}

async function fetchCloudRunSamples(
  readCloudRun: CloudRunMetricsReader,
  projectId: string,
  uiServiceName: string,
  timeoutMs: number
): Promise<SloWindowSamples> {
  const entries = await Promise.all(
    CLOUD_RUN_WINDOWS.map(async (key): Promise<readonly [WindowKey, WindowSample]> => {
      const m = await readCloudRun({
        projectId,
        service: uiServiceName,
        windowMinutes: WINDOW_MINUTES[key],
        timeoutMs,
      });
      if (
        m.missing.requestCount?.startsWith('unavailable:') ||
        m.missing.errorRate?.startsWith('unavailable:')
      ) {
        throw new SourceUnavailableError('cloud_monitoring_unavailable');
      }
      if (m.requestCount === null) return [key, { totalEvents: 0, badEvents: 0 }];
      const totalEvents = Math.max(0, Math.round(m.requestCount));
      const badEvents = Math.min(
        totalEvents,
        Math.max(0, Math.round(totalEvents * (m.errorRate ?? 0)))
      );
      return [key, { totalEvents, badEvents }];
    })
  );
  return Object.fromEntries(entries) as SloWindowSamples;
}

interface DefaultSloSourcesOptions {
  readonly projectId?: string;
  readonly deployEnv?: 'prod' | 'dev';
  readonly uiServiceName?: string;
  readonly timeoutMs?: number;
  readonly runBqQuery?: BqQueryRunner;
  readonly readCloudRun?: CloudRunMetricsReader;
}

/** Builds default production fetchers for all 6 SLIs. */
export function createDefaultSloSources(
  options: DefaultSloSourcesOptions = {}
): SloSampleSourceMap {
  const projectId = assertValidProjectId(options.projectId ?? DEFAULT_PROJECT_ID);
  const deployEnv = options.deployEnv ?? 'prod';
  const uiServiceName = options.uiServiceName ?? DEFAULT_UI_SERVICE;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runBq = options.runBqQuery ?? createBigQueryRunner(projectId);
  const readCloudRun = options.readCloudRun ?? readCloudRunMetrics;
  const envParam: BqQueryParam = { name: 'env', type: 'STRING', value: deployEnv };

  const querySimple = (table: string, extraWhere: string, badCond: string): SloSampleFetcher => {
    const sql = buildWindowSelectSql(
      `${projectId}.ferni_events.${table}`,
      extraWhere,
      'TRUE',
      badCond
    );
    return async () => parseWindowRow(await runBq(sql, [envParam], timeoutMs));
  };

  return {
    voice_turn_g2g_latency: async (slo) => {
      const sql = buildWindowSelectSql(
        `${projectId}.ferni_events.voice_trace_spans`,
        '',
        'g2g_ms IS NOT NULL',
        'g2g_ms > @thresholdMs'
      );
      const p: BqQueryParam = {
        name: 'thresholdMs',
        type: 'INT64',
        value: String(slo.thresholdMs ?? 2400),
      };
      return parseWindowRow(await runBq(sql, [envParam, p], timeoutMs));
    },
    voice_call_completion: querySimple(
      'call_events',
      " AND event_type = 'call_end'",
      "end_reason IN ('error', 'disconnect', 'abnormal', 'timeout')"
    ),
    tts_gateway_reliability: querySimple(
      'turn_metrics',
      '',
      'tts_first_audio_ms IS NULL OR tts_first_audio_ms <= 0'
    ),
    llm_turn_reliability: querySimple(
      'turn_metrics',
      '',
      'llm_first_token_ms IS NULL OR llm_first_token_ms <= 0'
    ),
    synthetic_canary_health: querySimple('canary_probe_runs', '', 'NOT passed'),
    ui_api_availability: async () =>
      fetchCloudRunSamples(readCloudRun, projectId, uiServiceName, timeoutMs),
  };
}

/** Queries p50/p95/p99 hop latency breakdown from `ferni_events.voice_trace_spans`. */
export async function queryWaterfallPercentiles(options: {
  readonly projectId?: string;
  readonly deployEnv?: 'prod' | 'dev';
  readonly windowMinutes: number;
  readonly timeoutMs?: number;
  readonly runBqQuery?: BqQueryRunner;
}): Promise<{ readonly sampleCount: number; readonly hops: readonly HopPercentiles[] }> {
  const projectId = assertValidProjectId(options.projectId ?? DEFAULT_PROJECT_ID);
  const runBq = options.runBqQuery ?? createBigQueryRunner(projectId);
  const hopKeys: ReadonlyArray<WaterfallHop | 'glass_to_glass'> = [
    ...WATERFALL_HOPS,
    'glass_to_glass',
  ];
  const quantileExprs = hopKeys.flatMap((hop) => [
    `APPROX_QUANTILES(${HOP_COLUMNS[hop]}, 100)[SAFE_OFFSET(50)]`,
    `APPROX_QUANTILES(${HOP_COLUMNS[hop]}, 100)[SAFE_OFFSET(95)]`,
    `APPROX_QUANTILES(${HOP_COLUMNS[hop]}, 100)[SAFE_OFFSET(99)]`,
  ]);
  const sql = `SELECT COUNT(*), ${quantileExprs.join(', ')} FROM \`${projectId}.ferni_events.voice_trace_spans\` WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @windowMinutes MINUTE)`;
  const rows = await runBq(
    sql,
    [
      { name: 'env', type: 'STRING', value: options.deployEnv ?? 'prod' },
      { name: 'windowMinutes', type: 'INT64', value: String(options.windowMinutes) },
    ],
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  );
  const first = rows[0];
  if (first === undefined || first.length < 1 + hopKeys.length * 3) {
    throw new SourceUnavailableError('bigquery_empty_aggregate');
  }
  return {
    sampleCount: parseNonNegInt(first[0]),
    hops: hopKeys.map((hop, idx) => ({
      hop,
      p50Ms: parseOptionalMetric(first[1 + idx * 3]),
      p95Ms: parseOptionalMetric(first[2 + idx * 3]),
      p99Ms: parseOptionalMetric(first[3 + idx * 3]),
    })),
  };
}
