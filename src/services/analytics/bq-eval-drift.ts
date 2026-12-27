/**
 * BigQuery Eval Drift Reader (`johnb-2025.ferni_events.eval_results`).
 *
 * Compares the latest CI/bench eval run per `(scenario, metric)` against its
 * 7-day rolling baseline (prior runs within 30 days) with 5s timeout and 60s cache.
 * Returns null cleanly when credentials are absent, table is empty, or in tests
 * without an injected runner.
 *
 * @module services/analytics/bq-eval-drift
 */
import { createBigQueryRunner, type BqQueryRunner } from '../sre/burn-rate-bigquery.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BqEvalDrift' });
const GCP_PROJECT = process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
const DATASET = 'ferni_events';
const QUERY_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 60_000;
const DRIFT_THRESHOLD = 0.03;

/**
 * Run ids of the production flywheel (`live-YYYYMMDD[-build]`). A live run is one UTC day of
 * sampled turns, each scored 0/1, so its rows are averaged into one run value before comparing.
 */
export const LIVE_EVAL_RUN_PREFIX = 'live-';
const isLiveRunId = (runId: string | null | undefined): boolean =>
  (runId ?? '').startsWith(LIVE_EVAL_RUN_PREFIX);

interface EvalDriftMetric {
  readonly scenario: string;
  readonly metric: string;
  readonly latestValue: number;
  readonly rolling7dAvg: number | null;
  readonly delta: number | null;
  readonly drifted: boolean;
}

export interface EvalDriftSummary {
  readonly source: 'bigquery';
  readonly latestRunId: string | null;
  readonly latestTs: string | null;
  readonly driftedCount: number;
  readonly metrics: readonly EvalDriftMetric[];
}

let defaultRunner: BqQueryRunner | null = null;
let cached: { at: number; value: EvalDriftSummary | null } | null = null;

function getRunner(override?: BqQueryRunner): BqQueryRunner | null {
  if (override) return override;
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') return null;
  if (!defaultRunner) defaultRunner = createBigQueryRunner(GCP_PROJECT);
  return defaultRunner;
}

const toFinite = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10_000) / 10_000 : null;
};

/** Reads latest eval_results run vs 7d rolling average per `(scenario, metric)`. */
export async function readEvalDriftFromBq(
  runner?: BqQueryRunner
): Promise<EvalDriftSummary | null> {
  if (!runner && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value;
  }
  try {
    const run = getRunner(runner);
    if (!run) return null;
    const sql = `
      WITH scored AS (
        SELECT event_ts, env, run_id, scenario, metric, value
        FROM \`${GCP_PROJECT}.${DATASET}.eval_results\`
        WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @windowDays DAY)
          AND scenario IS NOT NULL AND metric IS NOT NULL AND value IS NOT NULL
      ),
      recent AS (
        SELECT event_ts, run_id, scenario, metric, value
        FROM scored
        WHERE NOT STARTS_WITH(IFNULL(run_id, ''), @livePrefix)
        UNION ALL
        SELECT MAX(event_ts) AS event_ts, run_id, scenario, metric, AVG(value) AS value
        FROM scored
        WHERE STARTS_WITH(run_id, @livePrefix) AND env = 'prod'
        GROUP BY run_id, scenario, metric
      ),
      ranked AS (
        SELECT *,
               ROW_NUMBER() OVER (PARTITION BY scenario, metric ORDER BY event_ts DESC) AS rn
        FROM recent
      ),
      latest AS (
        SELECT scenario, metric, value AS latest_val, event_ts AS latest_ts, run_id
        FROM ranked WHERE rn = 1
      ),
      baseline AS (
        SELECT l.scenario, l.metric, AVG(r.value) AS avg_7d
        FROM latest l
        JOIN recent r
          ON r.scenario = l.scenario
         AND r.metric = l.metric
         AND r.event_ts < l.latest_ts
         AND r.event_ts >= TIMESTAMP_SUB(l.latest_ts, INTERVAL 7 DAY)
        GROUP BY l.scenario, l.metric
      )
      SELECT l.scenario, l.metric, l.latest_val, b.avg_7d, l.run_id, CAST(l.latest_ts AS STRING)
      FROM latest l
      LEFT JOIN baseline b ON b.scenario = l.scenario AND b.metric = l.metric
      ORDER BY l.scenario, l.metric
      LIMIT 100`;
    const rows = await run(
      sql,
      [
        { name: 'windowDays', type: 'INT64', value: '30' },
        { name: 'livePrefix', type: 'STRING', value: LIVE_EVAL_RUN_PREFIX },
      ],
      QUERY_TIMEOUT_MS
    );
    if (!rows || rows.length === 0) {
      if (!runner) cached = { at: Date.now(), value: null };
      return null;
    }

    let latestRunId: string | null = null;
    let latestTs: string | null = null;
    const metrics: EvalDriftMetric[] = [];
    for (const row of rows) {
      const scenario = row[0] ?? '';
      const metric = row[1] ?? '';
      const latestValue = toFinite(row[2]);
      if (!scenario || !metric || latestValue === null) continue;
      const rolling7dAvg = toFinite(row[3]);
      const delta =
        rolling7dAvg !== null ? Math.round((latestValue - rolling7dAvg) * 10_000) / 10_000 : null;
      const drifted = delta !== null && Math.abs(delta) > DRIFT_THRESHOLD;
      // The latest run names the newest bench run; live days are drift inputs, not runs to show.
      if (row[5] && !isLiveRunId(row[4]) && (!latestTs || row[5] > latestTs)) {
        latestTs = row[5];
        latestRunId = row[4] ?? latestRunId;
      }
      metrics.push({ scenario, metric, latestValue, rolling7dAvg, delta, drifted });
    }
    if (metrics.length === 0) return null;
    const summary: EvalDriftSummary = {
      source: 'bigquery',
      latestRunId,
      latestTs,
      driftedCount: metrics.filter((m) => m.drifted).length,
      metrics,
    };
    if (!runner) cached = { at: Date.now(), value: summary };
    return summary;
  } catch (error) {
    log.debug(
      { errorKind: error instanceof Error ? error.name : typeof error },
      'BigQuery eval drift read unavailable'
    );
    return null;
  }
}
