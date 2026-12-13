/**
 * BigQuery REST v2 live SLO provider and burn threshold evaluator for the
 * cohort rollout SLO monitor.
 *
 * Reads TTFA p95, barge-in error rate, PROMISE_OUTCOME fail rate, crash rate,
 * and Wave 7 27-check freshness without extra SDK dependencies.
 *
 * @module services/platform/rollout-slo-bigquery
 */
import { GoogleAuth } from 'google-auth-library';

export interface LiveSloSnapshot {
  readonly ttfaP95Ms: number;
  readonly bargeInErrorRate: number;
  readonly promiseOutcomeFailRate: number;
  readonly crashRate: number;
  readonly wave7ChecksFresh: boolean;
  readonly wave7ChecksCount: number;
  readonly wave7MaxAgeMinutes: number;
  readonly observedAtMs: number;
}

export interface SloThresholds {
  readonly maxTtfaP95Ms: number;
  readonly maxBargeInErrorRate: number;
  readonly maxPromiseOutcomeFailRate: number;
  readonly maxCrashRate: number;
  readonly minWave7ChecksCount: number;
  readonly maxWave7AgeMinutes: number;
}

export const DEFAULT_SLO_THRESHOLDS: SloThresholds = {
  maxTtfaP95Ms: 800,
  maxBargeInErrorRate: 0.03,
  maxPromiseOutcomeFailRate: 0.02,
  maxCrashRate: 0.005,
  minWave7ChecksCount: 27,
  maxWave7AgeMinutes: 60,
};

export interface SloHealthResult {
  readonly healthy: boolean;
  readonly breaches: readonly string[];
}

export interface SloDataProvider {
  fetchLiveSlo: (batchId: string, windowMinutes: number) => Promise<LiveSloSnapshot>;
}

export interface BigQuerySloProviderOptions {
  readonly projectId?: string;
  readonly dataset?: string;
  readonly fetchImpl?: typeof fetch;
  readonly getAccessToken?: () => Promise<string | null>;
}

interface BqQueryResponse {
  rows?: Array<{ f?: Array<{ v?: unknown }> }>;
}

const BIGQUERY_SCOPE = 'https://www.googleapis.com/auth/bigquery.readonly';
const DEFAULT_PROJECT = 'johnb-2025';
const DEFAULT_DATASET = 'ferni_slo';

/** Evaluate a live SLO snapshot against configured burn thresholds. */
export function evaluateSloHealth(
  snapshot: LiveSloSnapshot,
  thresholds: SloThresholds = DEFAULT_SLO_THRESHOLDS
): SloHealthResult {
  const breaches: string[] = [];
  if (snapshot.ttfaP95Ms > thresholds.maxTtfaP95Ms) breaches.push('ttfa_p95_burn');
  if (snapshot.bargeInErrorRate > thresholds.maxBargeInErrorRate) {
    breaches.push('barge_in_error_burn');
  }
  if (snapshot.promiseOutcomeFailRate > thresholds.maxPromiseOutcomeFailRate) {
    breaches.push('promise_outcome_fail_burn');
  }
  if (snapshot.crashRate > thresholds.maxCrashRate) breaches.push('crash_rate_burn');
  const wave7Stale =
    !snapshot.wave7ChecksFresh ||
    snapshot.wave7ChecksCount < thresholds.minWave7ChecksCount ||
    snapshot.wave7MaxAgeMinutes > thresholds.maxWave7AgeMinutes;
  if (wave7Stale) breaches.push('wave7_freshness_stale');
  return { healthy: breaches.length === 0, breaches };
}

function parseBqNumber(cell: { v?: unknown } | undefined, fallback: number): number {
  const num = Number(cell?.v);
  return Number.isFinite(num) ? num : fallback;
}

function parseBqBoolean(cell: { v?: unknown } | undefined): boolean {
  return cell?.v === true || cell?.v === 'true';
}

/** BigQuery REST v2 live SLO provider. */
export function createBigQuerySloProvider(opts: BigQuerySloProviderOptions = {}): SloDataProvider {
  const projectId = opts.projectId ?? DEFAULT_PROJECT;
  const dataset = opts.dataset ?? DEFAULT_DATASET;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const getToken =
    opts.getAccessToken ??
    (async (): Promise<string | null> => {
      const auth = new GoogleAuth({ scopes: [BIGQUERY_SCOPE] });
      const client = await auth.getClient();
      const { token } = await client.getAccessToken();
      return token ?? null;
    });

  return {
    async fetchLiveSlo(batchId: string, windowMinutes: number): Promise<LiveSloSnapshot> {
      const token = await getToken();
      if (!token) throw new Error('bigquery_missing_access_token');
      const safeWindow = Math.max(1, Math.min(1440, Math.floor(windowMinutes)));
      const query = [
        'SELECT ttfa_p95_ms, barge_in_error_rate, promise_outcome_fail_rate,',
        '       crash_rate, wave7_checks_fresh, wave7_checks_count, wave7_max_age_minutes',
        `FROM \`${projectId}.${dataset}.rollout_live_slo_summary\``,
        `WHERE window_minutes = ${safeWindow}`,
        'ORDER BY observed_at DESC LIMIT 1',
      ].join(' ');
      const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/queries`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, useLegacySql: false }),
      });
      if (!res.ok) throw new Error(`bigquery_http_${res.status}`);
      const payload = (await res.json()) as BqQueryResponse;
      const cells = payload.rows?.[0]?.f;
      if (!cells || cells.length < 7) throw new Error(`bigquery_empty_slo_${batchId}`);
      return {
        ttfaP95Ms: parseBqNumber(cells[0], Number.POSITIVE_INFINITY),
        bargeInErrorRate: parseBqNumber(cells[1], 1),
        promiseOutcomeFailRate: parseBqNumber(cells[2], 1),
        crashRate: parseBqNumber(cells[3], 1),
        wave7ChecksFresh: parseBqBoolean(cells[4]),
        wave7ChecksCount: parseBqNumber(cells[5], 0),
        wave7MaxAgeMinutes: parseBqNumber(cells[6], Number.POSITIVE_INFINITY),
        observedAtMs: Date.now(),
      };
    },
  };
}
