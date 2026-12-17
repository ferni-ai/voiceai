/**
 * BigQuery-backed Admin Call & Turn Readers (johnb-2025.ferni_events).
 *
 * Provides persisted voice-agent telemetry from `ferni_events.call_events` and
 * `ferni_events.turn_metrics` for process-isolated Cloud Run admin routes.
 * Zero-PII: aggregates and hashed session identifiers (`session_hash`) only.
 *
 * @module services/analytics/bq-admin-call-readers
 */
import { createBigQueryRunner, type BqQueryRunner } from '../sre/burn-rate-bigquery.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BqAdminCallReaders' });
export const BQ_GCP_PROJECT =
  process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
export const BQ_DATASET = 'ferni_events';
export const BQ_QUERY_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 60_000;

interface BqDashboardSession {
  id: string;
  persona: string;
  startTime: string;
  duration: number;
  messageCount: number;
}

interface BqDashboardSummary {
  totalSessions: number;
  avgLatencyMs: number;
  errorRate: number;
  recentSessions: BqDashboardSession[];
  source: 'bigquery';
}

interface BqHandoffEvent {
  id: string;
  sessionHash: string;
  persona: string;
  handoffs: number;
  durationMs: number;
  endReason: string;
  timestamp: string;
}

interface BqRecentHandoffs {
  events: BqHandoffEvent[];
  totalHandoffs: number;
  callsWithHandoffs: number;
  source: 'bigquery';
}

interface BqVoiceDashboard {
  totalCalls: number;
  totalTurns: number;
  avgTurnMs: number;
  p50TurnMs: number | null;
  p90TurnMs: number | null;
  avgFirstResponseMs: number | null;
  slowTurnPercentage: number;
  avgSttMs: number | null;
  avgLlmFirstTokenMs: number | null;
  avgTtsFirstAudioMs: number | null;
  toolCallsTotal: number;
  turnsWithTools: number;
  totalInterruptions: number;
  totalHandoffs: number;
  avgQualityScore: number | null;
  source: 'bigquery';
}

let defaultRunner: BqQueryRunner | null = null;
const queryCache = new Map<string, { at: number; value: unknown }>();

function getRunner(override?: BqQueryRunner): BqQueryRunner | null {
  if (override) return override;
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') return null;
  if (!defaultRunner) defaultRunner = createBigQueryRunner(BQ_GCP_PROJECT);
  return defaultRunner;
}

export const toBqNum = (c: string | null | undefined): number =>
  c && Number.isFinite(Number(c)) ? Number(c) : 0;
export const toBqOptNum = (c: string | null | undefined): number | null =>
  c && Number.isFinite(Number(c)) ? Math.round(Number(c) * 100) / 100 : null;
const roundBq2 = (n: number): number => Math.round(n * 100) / 100;
export const roundBq4 = (n: number): number => Math.round(n * 10_000) / 10_000;
export const bqEnvParam = (env: string): { name: string; type: 'STRING'; value: string } => ({
  name: 'env',
  type: 'STRING',
  value: env,
});
export const bqIntParam = (
  name: string,
  n: number
): { name: string; type: 'INT64'; value: string } => ({
  name,
  type: 'INT64',
  value: String(n),
});

export function activeCallBqEnv(): 'prod' | 'dev' {
  const named = (process.env.DEPLOY_ENV || process.env.NODE_ENV || '').toLowerCase();
  return named === 'production' || named === 'prod' ? 'prod' : 'dev';
}

export async function cachedBqCallQuery<T>(
  key: string,
  fn: (run: BqQueryRunner) => Promise<T | null>,
  override?: BqQueryRunner
): Promise<T | null> {
  if (!override) {
    const cached = queryCache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value as T | null;
  }
  try {
    const run = getRunner(override);
    if (!run) return null;
    const value = await fn(run);
    if (!override) queryCache.set(key, { at: Date.now(), value });
    return value;
  } catch (error) {
    log.debug({ key, error: String(error) }, 'BigQuery call reader unavailable');
    return null;
  }
}

/** Dashboard summary & recent sessions from `call_events`. */
export async function readDashboardSummaryFromBq(
  windowHours = 24,
  runner?: BqQueryRunner
): Promise<BqDashboardSummary | null> {
  const env = activeCallBqEnv();
  const safeHours = Math.max(1, Math.min(168, Math.trunc(windowHours)));
  return cachedBqCallQuery(
    `dash:${env}:${safeHours}`,
    async (run) => {
      const aggSql = `
        SELECT COUNT(*), AVG(COALESCE(p50_turn_ms, first_response_ms)),
               COUNTIF(end_reason IN ('error', 'timeout', 'disconnect', 'failed'))
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)`;
      const params = [bqEnvParam(env), bqIntParam('hours', safeHours)];
      const aggRow = (await run(aggSql, params, BQ_QUERY_TIMEOUT_MS))[0];
      if (!aggRow) return null;
      const totalSessions = Math.round(toBqNum(aggRow[0]));
      if (totalSessions === 0) return null;

      const listSql = `
        SELECT COALESCE(session_hash, 'unknown'), COALESCE(persona, 'ferni'),
               CAST(event_ts AS STRING), COALESCE(duration_ms, 0), COALESCE(turns, 0)
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        ORDER BY event_ts DESC LIMIT 20`;
      const rows = await run(listSql, params, BQ_QUERY_TIMEOUT_MS);
      const recentSessions: BqDashboardSession[] = rows.map((r) => ({
        id: r[0] || 'unknown',
        persona: r[1] || 'ferni',
        startTime: r[2] || new Date().toISOString(),
        duration: Math.round(toBqNum(r[3]) / 1000),
        messageCount: Math.round(toBqNum(r[4])),
      }));

      return {
        totalSessions,
        avgLatencyMs: Math.round(toBqNum(aggRow[1])),
        errorRate: roundBq4(toBqNum(aggRow[2]) / totalSessions),
        recentSessions,
        source: 'bigquery',
      };
    },
    runner
  );
}

/** Recent handoff calls from `call_events` over the last 7 days. */
export async function readRecentHandoffEventsFromBq(
  limit = 20,
  runner?: BqQueryRunner
): Promise<BqRecentHandoffs | null> {
  const env = activeCallBqEnv();
  const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  return cachedBqCallQuery(
    `handoff-recent:${env}:${safeLimit}`,
    async (run) => {
      const sql = `
        SELECT COALESCE(session_hash, 'unknown'), COALESCE(persona, 'ferni'),
               COALESCE(handoffs, 0), COALESCE(duration_ms, 0),
               COALESCE(end_reason, 'normal'), CAST(event_ts AS STRING)
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
          AND handoffs > 0
        ORDER BY event_ts DESC LIMIT @limit`;
      const rows = await run(
        sql,
        [bqEnvParam(env), bqIntParam('limit', safeLimit)],
        BQ_QUERY_TIMEOUT_MS
      );
      if (rows.length === 0) return null;
      const events: BqHandoffEvent[] = rows.map((r, idx) => ({
        id: `bq-hoff-${r[0] || idx}`,
        sessionHash: r[0] || 'unknown',
        persona: r[1] || 'ferni',
        handoffs: Math.round(toBqNum(r[2])),
        durationMs: Math.round(toBqNum(r[3])),
        endReason: r[4] || 'normal',
        timestamp: r[5] || new Date().toISOString(),
      }));
      return {
        events,
        totalHandoffs: events.reduce((sum, e) => sum + e.handoffs, 0),
        callsWithHandoffs: events.length,
        source: 'bigquery',
      };
    },
    runner
  );
}

/** Voice-dashboard latency and tool usage metrics from `call_events` + `turn_metrics`. */
export async function readVoiceDashboardFromBq(
  windowHours = 24,
  runner?: BqQueryRunner
): Promise<BqVoiceDashboard | null> {
  const env = activeCallBqEnv();
  const safeHours = Math.max(1, Math.min(168, Math.trunc(windowHours)));
  return cachedBqCallQuery(
    `voice-dash:${env}:${safeHours}`,
    async (run) => {
      const sql = `
        WITH calls AS (
          SELECT p50_turn_ms, p90_turn_ms, first_response_ms, turns, interruptions, handoffs, quality_score
          FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        ), turns AS (
          SELECT reply_delay_ms, stt_ms, llm_first_token_ms, tts_first_audio_ms,
                 ARRAY_LENGTH(tools_called) AS tool_cnt
          FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.turn_metrics\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        )
        SELECT
          (SELECT COUNT(*) FROM calls), (SELECT COUNT(*) FROM turns),
          (SELECT AVG(COALESCE(p50_turn_ms, first_response_ms)) FROM calls),
          (SELECT AVG(p50_turn_ms) FROM calls WHERE p50_turn_ms > 0),
          (SELECT AVG(p90_turn_ms) FROM calls WHERE p90_turn_ms > 0),
          (SELECT AVG(first_response_ms) FROM calls WHERE first_response_ms > 0),
          (SELECT AVG(reply_delay_ms) FROM turns WHERE reply_delay_ms > 0),
          (SELECT COUNTIF(reply_delay_ms > 2000) FROM turns),
          (SELECT AVG(stt_ms) FROM turns WHERE stt_ms > 0),
          (SELECT AVG(llm_first_token_ms) FROM turns WHERE llm_first_token_ms > 0),
          (SELECT AVG(tts_first_audio_ms) FROM turns WHERE tts_first_audio_ms > 0),
          (SELECT COALESCE(SUM(tool_cnt), 0) FROM turns),
          (SELECT COUNTIF(tool_cnt > 0) FROM turns),
          (SELECT COALESCE(SUM(interruptions), 0) FROM calls),
          (SELECT COALESCE(SUM(handoffs), 0) FROM calls),
          (SELECT AVG(quality_score) FROM calls WHERE quality_score IS NOT NULL)`;
      const row = (
        await run(sql, [bqEnvParam(env), bqIntParam('hours', safeHours)], BQ_QUERY_TIMEOUT_MS)
      )[0];
      if (!row) return null;
      const totalCalls = Math.round(toBqNum(row[0]));
      const totalTurns = Math.round(toBqNum(row[1]));
      if (totalCalls === 0 && totalTurns === 0) return null;

      return {
        totalCalls,
        totalTurns,
        avgTurnMs: Math.round(toBqNum(row[6]) || toBqNum(row[2])),
        p50TurnMs: toBqOptNum(row[3]),
        p90TurnMs: toBqOptNum(row[4]),
        avgFirstResponseMs: toBqOptNum(row[5]),
        slowTurnPercentage: totalTurns > 0 ? roundBq2((toBqNum(row[7]) / totalTurns) * 100) : 0,
        avgSttMs: toBqOptNum(row[8]),
        avgLlmFirstTokenMs: toBqOptNum(row[9]),
        avgTtsFirstAudioMs: toBqOptNum(row[10]),
        toolCallsTotal: Math.round(toBqNum(row[11])),
        turnsWithTools: Math.round(toBqNum(row[12])),
        totalInterruptions: Math.round(toBqNum(row[13])),
        totalHandoffs: Math.round(toBqNum(row[14])),
        avgQualityScore: toBqOptNum(row[15]),
        source: 'bigquery',
      };
    },
    runner
  );
}
