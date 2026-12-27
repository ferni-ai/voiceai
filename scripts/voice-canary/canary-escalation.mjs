// Pure zero-PII BigQuery row validation, 1-strike/2-strike escalation, and alert formatting
// for the 24/7 synthetic voice canary runner (Wave S3 / PR S3.2).

export const OTHER = 'other';

export const ALLOWED_BQ_ENVS = new Set(['prod', 'dev', 'unknown']);

// Mirrors BQ_ENUMS.fail_reason in src/services/analytics/bq-fields.ts (pinned by unit test).
export const ALLOWED_FAIL_REASONS = new Set([
  'none',
  'CONNECT_FAILED',
  'CONNECT_TIMEOUT',
  'CONNECT_AUTH_ERROR',
  'AGENT_DISPATCH_TIMEOUT',
  'DISPATCH_ERROR',
  'GREETING_TIMEOUT',
  'GREETING_SLO_BREACH',
  'TURN1_TIMEOUT',
  'TURN1_G2G_SLO_BREACH',
  'BARGE_IN_NOT_STOPPED',
  'BARGE_IN_SLO_BREACH',
  'EMPTY_AUDIO',
  'SILENT_OUTPUT',
  'CLIPPING_EXCEEDED',
  'LOW_VOICED_RATIO',
  'DC_OFFSET_EXCEEDED',
  'DROPOUT_STREAK_EXCEEDED',
  'TEARDOWN_LEAK',
  'CLEANUP_ERROR',
  'TRANSPORT_ERROR',
  'FIXTURE_INTEGRITY_ERROR',
  'MISSING_ENV',
  'INVALID_ENV',
]);

export const PROD_HARD_FAIL_REASONS = new Set(['CONNECT_FAILED', 'SILENT_OUTPUT']);

const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const ZERO_TRACE_ID = '00000000000000000000000000000000';
const SHORT_SHA = /^(?=.*[a-f])[0-9a-f]{7,12}$/;
const FULL_SHA = /^[0-9a-f]{40}$/;
const GITHUB_RUN_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;

export function sanitizeEnv(raw) {
  const norm = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return ALLOWED_BQ_ENVS.has(norm) ? norm : OTHER;
}

export function sanitizeFailReason(raw, fallback = OTHER) {
  const norm = typeof raw === 'string' ? raw.trim() : '';
  if (!norm) return fallback;
  return ALLOWED_FAIL_REASONS.has(norm) ? norm : OTHER;
}

export function sanitizeTraceId(raw) {
  const norm = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return TRACE_ID_HEX.test(norm) && norm !== ZERO_TRACE_ID ? norm : OTHER;
}

export function sanitizeAgentVersion(raw) {
  const norm = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const candidate = FULL_SHA.test(norm) ? norm.slice(0, 12) : norm;
  return SHORT_SHA.test(candidate) ? candidate : OTHER;
}

function finiteIntOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
}

function finiteFloatOrNull(value, digits) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pickMaxFloat(a, b, digits) {
  const fa = finiteFloatOrNull(a, digits);
  const fb = finiteFloatOrNull(b, digits);
  if (fa === null) return fb;
  if (fb === null) return fa;
  return Math.max(fa, fb);
}

/** Strict room-teardown integrity check: refuses leaked or unverified room cleanup. */
export function isTeardownClean(report) {
  const stages = report?.stages;
  if (!stages || stages.teardownOk !== true) return false;
  const delta = stages.teardownActiveCallsDelta;
  return delta === undefined || delta === null || delta === 0;
}

/** Pick the single primary allowlisted fail_reason for BigQuery and escalation. */
export function deriveFailReason(report, teardownOk) {
  if (Boolean(report?.passed) && teardownOk) return 'none';
  if (typeof report?.failReason === 'string' && report.failReason.trim()) {
    return sanitizeFailReason(report.failReason);
  }
  const failCodes = Array.isArray(report?.failCodes) ? report.failCodes : [];
  const hardCode = failCodes.find((code) => PROD_HARD_FAIL_REASONS.has(String(code)));
  if (hardCode) return String(hardCode);
  if (typeof report?.infraErrorCode === 'string' && report.infraErrorCode.trim()) {
    return sanitizeFailReason(report.infraErrorCode);
  }
  if (failCodes.length > 0) return sanitizeFailReason(String(failCodes[0]));
  if (!teardownOk) return 'TEARDOWN_LEAK';
  return OTHER;
}

/** Build a zero-PII BigQuery ferni_events.canary_probe_runs row from a probe JSON report. */
export function buildCanaryBqRow(report, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const parsedTs =
    typeof report?.timestamp === 'string' && !Number.isNaN(Date.parse(report.timestamp))
      ? new Date(report.timestamp).toISOString()
      : now.toISOString();
  const teardownOk = isTeardownClean(report);
  const passed = Boolean(report?.passed) && teardownOk;
  const stages = report?.stages ?? {};
  const turn1Clarity = report?.clarity?.turn1;
  const greetingClarity = report?.clarity?.greeting;

  return {
    event_ts: parsedTs,
    env: sanitizeEnv(options.env ?? report?.env),
    trace_id: sanitizeTraceId(report?.traceId),
    agent_version: sanitizeAgentVersion(options.agentVersion ?? report?.agentVersion),
    passed,
    fail_reason: deriveFailReason(report, teardownOk),
    connect_ms: finiteIntOrNull(stages.connectMs),
    dispatch_ms: finiteIntOrNull(stages.agentDispatchMs),
    greeting_ms: finiteIntOrNull(stages.greetingFirstAudioMs),
    turn1_g2g_ms: finiteIntOrNull(stages.turn1GlassToGlassMs),
    barge_in_stop_ms: finiteIntOrNull(stages.bargeInStopMs),
    rms_dbfs: finiteFloatOrNull(turn1Clarity?.rmsDbfs ?? greetingClarity?.rmsDbfs, 2),
    clipping_ratio: pickMaxFloat(turn1Clarity?.clippingRatio, greetingClarity?.clippingRatio, 6),
    teardown_ok: teardownOk,
  };
}

/**
 * Evaluate 1-strike vs 2-strike escalation rules:
 * - 1 strike on prod for hard failures (CONNECT_FAILED, SILENT_OUTPUT)
 * - 2 consecutive failures on dev or prod for any failure
 */
export function evaluateCanaryEscalation(currentRow, recentRuns = []) {
  const teardownLeakDetected = currentRow.teardown_ok === false;
  if (currentRow.passed === true) {
    return {
      shouldEscalate: false,
      strikeCount: 0,
      escalationReason: 'none',
      teardownLeakDetected,
    };
  }

  let priorConsecutiveFailures = 0;
  for (const run of recentRuns) {
    if (!run || (currentRow.trace_id !== OTHER && run.trace_id === currentRow.trace_id)) continue;
    if (run.passed === false) priorConsecutiveFailures += 1;
    else break;
  }

  const strikeCount = 1 + priorConsecutiveFailures;
  const isProdHardFailure =
    currentRow.env === 'prod' && PROD_HARD_FAIL_REASONS.has(currentRow.fail_reason);
  const isConsecutiveFailure = strikeCount >= 2;
  const shouldEscalate = isProdHardFailure || isConsecutiveFailure;
  const escalationReason = isProdHardFailure
    ? 'prod_hard_failure'
    : isConsecutiveFailure
      ? 'consecutive_failures'
      : 'none';

  return { shouldEscalate, strikeCount, escalationReason, teardownLeakDetected };
}

/** Build Cloud Monitoring gauge timeSeries for custom.googleapis.com/ferni/voice_canary/*. */
export function buildCanaryTimeSeries(
  row,
  projectId,
  metricPrefix = 'custom.googleapis.com/ferni',
  now = new Date()
) {
  const ms = now.getTime();
  const interval = {
    endTime: { seconds: Math.floor(ms / 1000), nanos: (ms % 1000) * 1_000_000 },
  };
  const resource = { type: 'global', labels: { project_id: projectId } };
  const makeGauge = (name, value, labels) => ({
    metric: { type: `${metricPrefix}/${name}`, labels },
    resource,
    metricKind: 'GAUGE',
    valueType: 'INT64',
    points: [{ interval, value: { int64Value: String(Math.round(value)) } }],
  });

  const series = [
    makeGauge('voice_canary/pass', row.passed ? 1 : 0, {
      env: row.env,
      fail_reason: row.fail_reason,
    }),
  ];
  if (typeof row.turn1_g2g_ms === 'number' && row.turn1_g2g_ms >= 0) {
    series.push(makeGauge('voice_canary/turn1_g2g_ms', row.turn1_g2g_ms, { env: row.env }));
  }
  if (typeof row.barge_in_stop_ms === 'number' && row.barge_in_stop_ms >= 0) {
    series.push(makeGauge('voice_canary/barge_in_ms', row.barge_in_stop_ms, { env: row.env }));
  }
  return series;
}

/** Build an opsAlert-compatible structured Cloud Logging error payload (strictly zero PII). */
export function formatOpsAlertPayload(row, escalation, options = {}) {
  const rawUrl = typeof options.runUrl === 'string' ? options.runUrl.trim() : '';
  const runUrl = GITHUB_RUN_URL.test(rawUrl) ? rawUrl : undefined;
  return {
    severity: 'ERROR',
    opsAlert: `voice-canary:${row.env}`,
    module: 'voice-canary-sink',
    msg: `Synthetic voice canary failed on ${row.env} (${row.fail_reason}, strike ${escalation.strikeCount}, ${escalation.escalationReason})`,
    env: row.env,
    traceId: row.trace_id,
    agentVersion: row.agent_version,
    failReason: row.fail_reason,
    strikeCount: escalation.strikeCount,
    escalationReason: escalation.escalationReason,
    teardownOk: row.teardown_ok,
    teardownLeakDetected: escalation.teardownLeakDetected,
    connectMs: row.connect_ms,
    dispatchMs: row.dispatch_ms,
    greetingMs: row.greeting_ms,
    turn1G2gMs: row.turn1_g2g_ms,
    bargeInStopMs: row.barge_in_stop_ms,
    rmsDbfs: row.rms_dbfs,
    clippingRatio: row.clipping_ratio,
    ...(runUrl ? { runUrl } : {}),
  };
}

/** Build a Slack webhook payload strictly from sanitized opsAlert fields (zero PII). */
export function formatSlackPayload(alertPayload) {
  const parts = [
    `[opsAlert:${alertPayload.opsAlert}] ${alertPayload.msg}`,
    `trace_id=${alertPayload.traceId} version=${alertPayload.agentVersion} teardown_ok=${alertPayload.teardownOk}`,
    `turn1_g2g_ms=${alertPayload.turn1G2gMs ?? 'n/a'} barge_in_ms=${alertPayload.bargeInStopMs ?? 'n/a'} rms_dbfs=${alertPayload.rmsDbfs ?? 'n/a'}`,
  ];
  if (alertPayload.runUrl) parts.push(alertPayload.runUrl);
  return { text: parts.join('\n') };
}
