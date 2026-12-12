#!/usr/bin/env node
// BigQuery sink, optional Cloud Monitoring gauge exporter, and 1-strike/2-strike escalation
// runner for the 24/7 synthetic voice canary (Wave S3 / PR S3.2). Strictly zero PII.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import {
  ALLOWED_BQ_ENVS,
  ALLOWED_FAIL_REASONS,
  OTHER,
  PROD_HARD_FAIL_REASONS,
  buildCanaryBqRow,
  buildCanaryTimeSeries,
  evaluateCanaryEscalation,
  formatOpsAlertPayload,
  formatSlackPayload,
} from './canary-escalation.mjs';

export {
  ALLOWED_BQ_ENVS,
  ALLOWED_FAIL_REASONS,
  OTHER,
  PROD_HARD_FAIL_REASONS,
  buildCanaryBqRow,
  buildCanaryTimeSeries,
  evaluateCanaryEscalation,
  formatOpsAlertPayload,
  formatSlackPayload,
};

const DEFAULT_PROJECT = 'johnb-2025';
const DEFAULT_DATASET = 'ferni_events';
const DEFAULT_TABLE = 'canary_probe_runs';
const REQUEST_TIMEOUT_MS = 10_000;
const ON_VALUES = new Set(['on', 'true', '1', 'live']);

/** Mirror CANARY_METRICS_EXPORT flag semantics (default: off). */
export function isCanaryMetricsExportEnabled(envVars = process.env) {
  const raw =
    typeof envVars?.CANARY_METRICS_EXPORT === 'string' ? envVars.CANARY_METRICS_EXPORT : '';
  return ON_VALUES.has(raw.trim().toLowerCase());
}

async function getGcpClient(scopes) {
  const { GoogleAuth } = await import('google-auth-library');
  return new GoogleAuth({ scopes }).getClient();
}

/** Stream one sanitized canary_probe_runs row into BigQuery via tabledata.insertAll. */
export async function streamCanaryRowToBigQuery(row, options = {}) {
  const projectId = options.projectId || DEFAULT_PROJECT;
  const dataset = options.dataset || DEFAULT_DATASET;
  const table = options.table || DEFAULT_TABLE;
  if (typeof options.insertAll === 'function') {
    const reply = await options.insertAll(table, [row]);
    if (reply?.insertErrors?.length) {
      throw new Error(`BigQuery insert rejected ${reply.insertErrors.length} row(s)`);
    }
    return { inserted: true };
  }

  const client = await getGcpClient(['https://www.googleapis.com/auth/bigquery.insertdata']);
  const url = `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/datasets/${dataset}/tables/${table}/insertAll`;
  const res = await client.request({
    url,
    method: 'POST',
    timeout: REQUEST_TIMEOUT_MS,
    data: { rows: [{ insertId: randomUUID(), json: row }] },
  });
  const errors = res.data?.insertErrors?.length ?? 0;
  if (errors > 0) throw new Error(`BigQuery insert rejected ${errors} row(s)`);
  return { inserted: true };
}

/** Query the last 2 canary_probe_runs rows for `envName` to evaluate consecutive failures. */
export async function queryRecentCanaryRuns(envName, options = {}) {
  if (!ALLOWED_BQ_ENVS.has(envName)) return [];
  if (typeof options.queryRecentRuns === 'function') {
    return options.queryRecentRuns(envName);
  }

  const projectId = options.projectId || DEFAULT_PROJECT;
  const dataset = options.dataset || DEFAULT_DATASET;
  const table = options.table || DEFAULT_TABLE;
  const client = await getGcpClient(['https://www.googleapis.com/auth/bigquery.readonly']);
  const sql = `SELECT trace_id, passed, fail_reason, CAST(event_ts AS STRING) AS event_ts
FROM \`${projectId}.${dataset}.${table}\`
WHERE env = @env
ORDER BY event_ts DESC
LIMIT 2`;

  const res = await client.request({
    url: `https://bigquery.googleapis.com/bigquery/v2/projects/${projectId}/queries`,
    method: 'POST',
    timeout: REQUEST_TIMEOUT_MS,
    data: {
      query: sql,
      useLegacySql: false,
      timeoutMs: REQUEST_TIMEOUT_MS - 1_000,
      parameterMode: 'NAMED',
      queryParameters: [
        { name: 'env', parameterType: { type: 'STRING' }, parameterValue: { value: envName } },
      ],
    },
  });
  const rows = Array.isArray(res.data?.rows) ? res.data.rows : [];
  return rows.map((entry) => {
    const cells = Array.isArray(entry?.f) ? entry.f : [];
    return {
      trace_id: String(cells[0]?.v ?? OTHER),
      passed: cells[1]?.v === true || cells[1]?.v === 'true',
      fail_reason: String(cells[2]?.v ?? OTHER),
      event_ts: String(cells[3]?.v ?? ''),
    };
  });
}

/** Export canary gauges to Cloud Monitoring when CANARY_METRICS_EXPORT=on; no-op when off. */
export async function exportCanaryCloudMetrics(row, options = {}) {
  if (!isCanaryMetricsExportEnabled(options.envVars ?? process.env)) {
    return { exported: false, count: 0 };
  }
  const projectId = options.projectId || DEFAULT_PROJECT;
  const timeSeries = buildCanaryTimeSeries(
    row,
    projectId,
    options.metricPrefix,
    options.now instanceof Date ? options.now : new Date()
  );
  if (typeof options.writeTimeSeries === 'function') {
    await options.writeTimeSeries(`projects/${projectId}`, timeSeries);
    return { exported: true, count: timeSeries.length };
  }
  const client = await getGcpClient(['https://www.googleapis.com/auth/monitoring.write']);
  await client.request({
    url: `https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`,
    method: 'POST',
    timeout: REQUEST_TIMEOUT_MS,
    data: { timeSeries },
  });
  return { exported: true, count: timeSeries.length };
}

/** Post a zero-PII escalation notice to Slack if a webhook URL is configured. */
export async function sendSlackAlert(alertPayload, options = {}) {
  const webhookUrl =
    typeof options.slackWebhookUrl === 'string' ? options.slackWebhookUrl.trim() : '';
  if (!webhookUrl) return { sent: false };
  const body = formatSlackPayload(alertPayload);
  if (typeof options.postSlack === 'function') {
    await options.postSlack(webhookUrl, body);
    return { sent: true };
  }
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Slack webhook failed with HTTP ${res.status}`);
  return { sent: true };
}

/** End-to-end sink orchestration: sanitize -> query prior -> insert BQ -> export gauges -> escalate. */
export async function processCanaryProbeReport(report, options = {}) {
  const row = buildCanaryBqRow(report, options);
  const dryRun = Boolean(options.dryRun);
  const logError = options.logError ?? ((obj) => process.stderr.write(`${JSON.stringify(obj)}\n`));
  const logWarn = options.logWarn ?? ((obj) => process.stderr.write(`${JSON.stringify(obj)}\n`));

  let recentRuns = [];
  let queryFailed = false;
  if (!dryRun) {
    try {
      recentRuns = await queryRecentCanaryRuns(row.env, options);
    } catch {
      queryFailed = true;
      logWarn({
        severity: 'WARNING',
        module: 'voice-canary-sink',
        msg: 'Failed to query prior canary runs; proceeding with current run only',
        env: row.env,
        traceId: row.trace_id,
      });
    }
  } else if (Array.isArray(options.recentRuns)) {
    recentRuns = options.recentRuns;
  }

  let bqInserted = false;
  if (!dryRun) {
    await streamCanaryRowToBigQuery(row, options);
    bqInserted = true;
  }

  const metricsResult = dryRun
    ? { exported: false, count: 0 }
    : await exportCanaryCloudMetrics(row, options);

  const escalation = evaluateCanaryEscalation(row, recentRuns);
  let alertPayload = null;
  let slackSent = false;

  if (escalation.shouldEscalate) {
    alertPayload = formatOpsAlertPayload(row, escalation, options);
    logError(alertPayload);
    if (!dryRun) {
      const slackRes = await sendSlackAlert(alertPayload, options);
      slackSent = slackRes.sent;
    }
  } else if (escalation.teardownLeakDetected) {
    logWarn({
      severity: 'WARNING',
      module: 'voice-canary-sink',
      event: 'canary_teardown_leak',
      msg: `Synthetic voice canary teardown leak detected on ${row.env}`,
      env: row.env,
      traceId: row.trace_id,
      teardownOk: false,
    });
  }

  return {
    row,
    bqInserted,
    queryFailed,
    metricsExported: metricsResult.exported,
    metricsCount: metricsResult.count,
    escalation,
    alertPayload,
    slackSent,
  };
}

export function parseSinkArgs(argv) {
  let reportPath = '';
  let projectId = process.env.GOOGLE_CLOUD_PROJECT || DEFAULT_PROJECT;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--report' && argv[i + 1]) reportPath = argv[++i];
    else if (argv[i] === '--project' && argv[i + 1]) projectId = argv[++i];
    else if (argv[i] === '--dry-run') dryRun = true;
  }
  return { reportPath, projectId, dryRun };
}

async function main() {
  const { reportPath, projectId, dryRun } = parseSinkArgs(process.argv.slice(2));
  const raw = reportPath ? readFileSync(reportPath, 'utf8') : readFileSync(0, 'utf8');
  const report = JSON.parse(raw);
  const result = await processCanaryProbeReport(report, {
    projectId,
    dryRun,
    agentVersion: process.env.AGENT_VERSION || process.env.GITHUB_SHA,
    slackWebhookUrl: process.env.SLACK_WEBHOOK_URL,
    runUrl: process.env.GITHUB_RUN_URL,
    envVars: process.env,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    process.stderr.write(
      `${JSON.stringify({
        severity: 'ERROR',
        module: 'voice-canary-sink',
        msg: 'Canary BQ sink failed',
        errorName: err instanceof Error ? err.name : 'Error',
      })}\n`
    );
    process.exit(2);
  });
}
