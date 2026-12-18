/**
 * BigQuery-backed Speech & Human Listening Admin Readers (johnb-2025.ferni_events).
 *
 * Companion module to `bq-admin-call-readers.ts` serving speech/turn metrics and
 * listening/interruption/barge-in signals from `call_events` + `turn_metrics`.
 *
 * @module services/analytics/bq-admin-speech-readers
 */
import type { BqQueryRunner } from '../sre/burn-rate-bigquery.js';
import {
  activeCallBqEnv,
  BQ_DATASET,
  BQ_GCP_PROJECT,
  BQ_QUERY_TIMEOUT_MS,
  bqEnvParam,
  bqIntParam,
  cachedBqCallQuery,
  roundBq4,
  toBqNum,
  toBqOptNum,
} from './bq-admin-call-readers.js';

interface BqPersonaSpeechMetrics {
  personaId: string;
  sessionCount: number;
  totalTurns: number;
  avgResponseLatencyMs: number;
  avgSessionDurationSec: number;
  interruptionCount: number;
  avgQualityScore: number | null;
}

interface BqSpeechMetrics {
  totalSessions: number;
  totalTurns: number;
  avgDurationSec: number;
  maxDurationSec: number;
  avgResponseLatencyMs: number;
  p50LatencyMs: number;
  p90LatencyMs: number;
  totalInterruptions: number;
  interruptionRate: number;
  avgQualityScore: number | null;
  personas: BqPersonaSpeechMetrics[];
  source: 'bigquery';
}

interface BqListeningSignal {
  sessionId: string;
  timestamp: string;
  signalType: 'interruption' | 'pause_hold';
  severity: 'low' | 'medium' | 'high';
  details: string;
  persona: string;
  interruptions: number;
  turns: number;
}

interface BqHumanListening {
  windowHours: number;
  totalSessions: number;
  totalTurns: number;
  interruptionCount: number;
  interruptionRate: number;
  bargeInTurns: number;
  pauseHoldTurns: number;
  avgPauseHoldMs: number | null;
  avgEouDelayMs: number | null;
  avgQualityScore: number | null;
  signals: BqListeningSignal[];
  source: 'bigquery';
}

/** Global and per-persona speech/turn metrics from `call_events`. */
export async function readSpeechMetricsFromBq(
  windowHours = 24,
  runner?: BqQueryRunner
): Promise<BqSpeechMetrics | null> {
  const env = activeCallBqEnv();
  const safeHours = Math.max(1, Math.min(168, Math.trunc(windowHours)));
  return cachedBqCallQuery(
    `speech:${env}:${safeHours}`,
    async (run) => {
      const params = [bqEnvParam(env), bqIntParam('hours', safeHours)];
      const globalSql = `
        SELECT COUNT(*), COALESCE(SUM(turns), 0), AVG(duration_ms) / 1000.0,
               MAX(duration_ms) / 1000.0, AVG(COALESCE(p50_turn_ms, first_response_ms)),
               AVG(p50_turn_ms), AVG(p90_turn_ms), COALESCE(SUM(interruptions), 0),
               AVG(quality_score)
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)`;
      const row = (await run(globalSql, params, BQ_QUERY_TIMEOUT_MS))[0];
      if (!row) return null;
      const totalSessions = Math.round(toBqNum(row[0]));
      if (totalSessions === 0) return null;

      const personaSql = `
        SELECT COALESCE(persona, 'ferni'), COUNT(*), COALESCE(SUM(turns), 0),
               AVG(COALESCE(p50_turn_ms, first_response_ms)), AVG(duration_ms) / 1000.0,
               COALESCE(SUM(interruptions), 0), AVG(quality_score)
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        GROUP BY 1 ORDER BY 2 DESC LIMIT 20`;
      const personaRows = await run(personaSql, params, BQ_QUERY_TIMEOUT_MS);
      const personas: BqPersonaSpeechMetrics[] = personaRows.map((p) => ({
        personaId: p[0] || 'ferni',
        sessionCount: Math.round(toBqNum(p[1])),
        totalTurns: Math.round(toBqNum(p[2])),
        avgResponseLatencyMs: Math.round(toBqNum(p[3])),
        avgSessionDurationSec: Math.round(toBqNum(p[4])),
        interruptionCount: Math.round(toBqNum(p[5])),
        avgQualityScore: toBqOptNum(p[6]),
      }));

      const totalTurns = Math.round(toBqNum(row[1]));
      const totalInterruptions = Math.round(toBqNum(row[7]));
      return {
        totalSessions,
        totalTurns,
        avgDurationSec: Math.round(toBqNum(row[2])),
        maxDurationSec: Math.round(toBqNum(row[3])),
        avgResponseLatencyMs: Math.round(toBqNum(row[4])),
        p50LatencyMs: Math.round(toBqNum(row[5]) || toBqNum(row[4])),
        p90LatencyMs: Math.round(toBqNum(row[6]) || toBqNum(row[4])),
        totalInterruptions,
        interruptionRate: totalTurns > 0 ? roundBq4(totalInterruptions / totalTurns) : 0,
        avgQualityScore: toBqOptNum(row[8]),
        personas,
        source: 'bigquery',
      };
    },
    runner
  );
}

/** Listening, interruption, barge-in, and pause-hold signals from `call_events` + `turn_metrics`. */
export async function readHumanListeningFromBq(
  windowHours = 24,
  runner?: BqQueryRunner
): Promise<BqHumanListening | null> {
  const env = activeCallBqEnv();
  const safeHours = Math.max(1, Math.min(168, Math.trunc(windowHours)));
  return cachedBqCallQuery(
    `listening:${env}:${safeHours}`,
    async (run) => {
      const params = [bqEnvParam(env), bqIntParam('hours', safeHours)];
      const aggSql = `
        WITH calls AS (
          SELECT session_hash, turns, interruptions, quality_score
          FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        ), turns AS (
          SELECT interrupted, pause_hold_ms, eou_delay_ms
          FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.turn_metrics\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
        )
        SELECT
          (SELECT COUNT(DISTINCT session_hash) FROM calls),
          (SELECT COALESCE(SUM(turns), 0) FROM calls),
          (SELECT COALESCE(SUM(interruptions), 0) FROM calls),
          (SELECT COUNTIF(interrupted) FROM turns),
          (SELECT COUNTIF(pause_hold_ms > 0) FROM turns),
          (SELECT AVG(pause_hold_ms) FROM turns WHERE pause_hold_ms > 0),
          (SELECT AVG(eou_delay_ms) FROM turns WHERE eou_delay_ms > 0),
          (SELECT AVG(quality_score) FROM calls WHERE quality_score IS NOT NULL)`;
      const row = (await run(aggSql, params, BQ_QUERY_TIMEOUT_MS))[0];
      if (!row) return null;
      const totalSessions = Math.round(toBqNum(row[0]));
      if (totalSessions === 0) return null;

      const sigSql = `
        SELECT COALESCE(session_hash, 'unknown'), CAST(event_ts AS STRING),
               COALESCE(persona, 'ferni'), COALESCE(interruptions, 0), COALESCE(turns, 0)
        FROM \`${BQ_GCP_PROJECT}.${BQ_DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @hours HOUR)
          AND interruptions > 0
        ORDER BY event_ts DESC LIMIT 50`;
      const sigRows = await run(sigSql, params, BQ_QUERY_TIMEOUT_MS);
      const signals: BqListeningSignal[] = sigRows.map((s) => {
        const count = Math.round(toBqNum(s[3]));
        const severity: BqListeningSignal['severity'] =
          count >= 5 ? 'high' : count >= 2 ? 'medium' : 'low';
        return {
          sessionId: s[0] || 'unknown',
          timestamp: s[1] || new Date().toISOString(),
          signalType: 'interruption',
          severity,
          details: `${count} interruptions across ${Math.round(toBqNum(s[4]))} turns`,
          persona: s[2] || 'ferni',
          interruptions: count,
          turns: Math.round(toBqNum(s[4])),
        };
      });

      const totalTurns = Math.round(toBqNum(row[1]));
      const interruptionCount = Math.round(toBqNum(row[2]));
      return {
        windowHours: safeHours,
        totalSessions,
        totalTurns,
        interruptionCount,
        interruptionRate: totalTurns > 0 ? roundBq4(interruptionCount / totalTurns) : 0,
        bargeInTurns: Math.round(toBqNum(row[3])),
        pauseHoldTurns: Math.round(toBqNum(row[4])),
        avgPauseHoldMs: toBqOptNum(row[5]),
        avgEouDelayMs: toBqOptNum(row[6]),
        avgQualityScore: toBqOptNum(row[7]),
        signals,
        source: 'bigquery',
      };
    },
    runner
  );
}
