/**
 * BigQuery-backed Admin Telemetry Reader (johnb-2025.ferni_events).
 *
 * Bridges LiveKit Cloud voice-agent telemetry to Cloud Run `john-bogle-ui`:
 * queries turn_metrics, call_events, and canary_probe_runs with 5s timeouts
 * and 60s caching. Returns null cleanly when credentials are absent or in
 * unit tests without an injected runner, preserving honest-state fallbacks.
 *
 * @module services/analytics/bq-admin-reader
 */
import { createBigQueryRunner, type BqQueryRunner } from '../sre/burn-rate-bigquery.js';
import { PRICING } from '../observability/finops-prices.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BqAdminReader' });
const GCP_PROJECT = process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
const DATASET = 'ferni_events';
const QUERY_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 60_000;

interface BqConversationCounts {
  today: number;
  thisWeek: number;
  trend: 'up' | 'down' | 'neutral';
}
interface BqVoiceAgentMetrics {
  latencyMs: { p50: number | null; p95: number | null; p99: number | null };
  turnCount: number;
  canaryErrorRate: number | null;
}
interface BqFinOpsSummary {
  windowDays: number;
  source: 'bigquery';
  todayCost: number;
  monthCost: number;
  monthSessions: number;
  uniqueUsers: number;
  totalTurns: number;
  promptTokens: number;
  cachedPromptTokens: number;
  cacheHitRate: number;
  llmCost: number;
  ttsCost: number;
  sttCost: number;
  livekitCost: number;
  avgCostPerConversation: number;
}
interface BqHandoffSummary {
  totalHandoffs: number;
  callsWithHandoffs: number;
  totalCalls: number;
  source: 'bigquery';
}

let defaultRunner: BqQueryRunner | null = null;
const queryCache = new Map<string, { at: number; value: unknown }>();

function getRunner(override?: BqQueryRunner): BqQueryRunner | null {
  if (override) return override;
  if (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') return null;
  if (!defaultRunner) defaultRunner = createBigQueryRunner(GCP_PROJECT);
  return defaultRunner;
}

const toNum = (c: string | null | undefined): number =>
  c && Number.isFinite(Number(c)) ? Number(c) : 0;
const toOptNum = (c: string | null | undefined): number | null =>
  c && Number.isFinite(Number(c)) ? Math.round(Number(c) * 100) / 100 : null;
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
const envParam = (env: string) => ({ name: 'env', type: 'STRING' as const, value: env });
const intParam = (name: string, n: number) => ({ name, type: 'INT64' as const, value: String(n) });

function activeBqEnv(): 'prod' | 'dev' {
  const named = (process.env.DEPLOY_ENV || process.env.NODE_ENV || '').toLowerCase();
  return named === 'production' || named === 'prod' ? 'prod' : 'dev';
}

async function cachedQuery<T>(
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
    log.debug({ key, error: String(error) }, 'BigQuery admin read unavailable');
    return null;
  }
}

/** Distinct conversation sessions over 24h and 7d from turn_metrics + call_events. */
export async function readConversationCountsFromBq(
  runner?: BqQueryRunner
): Promise<BqConversationCounts | null> {
  const env = activeBqEnv();
  return cachedQuery(
    `conv:${env}`,
    async (run) => {
      const sql = `
        WITH sessions AS (
          SELECT session_hash, MIN(event_ts) AS ts FROM \`${GCP_PROJECT}.${DATASET}.turn_metrics\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND session_hash IS NOT NULL
          GROUP BY session_hash
          UNION DISTINCT
          SELECT session_hash, MIN(event_ts) AS ts FROM \`${GCP_PROJECT}.${DATASET}.call_events\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND session_hash IS NOT NULL
          GROUP BY session_hash
        )
        SELECT COUNT(DISTINCT IF(ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY), session_hash, NULL)),
               COUNT(DISTINCT session_hash) FROM sessions`;
      const row = (
        await run(sql, [{ name: 'env', type: 'STRING', value: env }], QUERY_TIMEOUT_MS)
      )[0];
      if (!row) return null;
      const today = Math.round(toNum(row[0]));
      const thisWeek = Math.round(toNum(row[1]));
      const dailyAvg = thisWeek / 7;
      const trend: BqConversationCounts['trend'] =
        thisWeek === 0
          ? 'neutral'
          : today > dailyAvg * 1.15
            ? 'up'
            : today < dailyAvg * 0.85
              ? 'down'
              : 'neutral';
      return { today, thisWeek, trend };
    },
    runner
  );
}

/** Voice-agent p50/p95/p99 reply_delay_ms, turn count, and canary error rate from BigQuery. */
export async function readVoiceAgentOpsMetricsFromBq(
  windowMinutes = 60,
  runner?: BqQueryRunner
): Promise<BqVoiceAgentMetrics | null> {
  const env = activeBqEnv();
  const safeWindow = Math.max(5, Math.min(1440, Math.trunc(windowMinutes)));
  return cachedQuery(
    `ops:${env}:${safeWindow}`,
    async (run) => {
      const sql = `
        WITH turns AS (
          SELECT reply_delay_ms FROM \`${GCP_PROJECT}.${DATASET}.turn_metrics\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @window MINUTE)
        ), canaries AS (
          SELECT passed FROM \`${GCP_PROJECT}.${DATASET}.canary_probe_runs\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @window MINUTE)
        )
        SELECT
          (SELECT COUNT(*) FROM turns),
          (SELECT APPROX_QUANTILES(reply_delay_ms, 100)[SAFE_OFFSET(50)] FROM turns WHERE reply_delay_ms > 0),
          (SELECT APPROX_QUANTILES(reply_delay_ms, 100)[SAFE_OFFSET(95)] FROM turns WHERE reply_delay_ms > 0),
          (SELECT APPROX_QUANTILES(reply_delay_ms, 100)[SAFE_OFFSET(99)] FROM turns WHERE reply_delay_ms > 0),
          (SELECT COUNT(*) FROM canaries),
          (SELECT COUNTIF(NOT passed) FROM canaries)`;
      const row = (
        await run(sql, [envParam(env), intParam('window', safeWindow)], QUERY_TIMEOUT_MS)
      )[0];
      if (!row) return null;
      const turnCount = Math.round(toNum(row[0]));
      const canaryCount = Math.round(toNum(row[4]));
      const canaryFail = Math.round(toNum(row[5]));
      if (turnCount === 0 && canaryCount === 0) return null;
      return {
        latencyMs: { p50: toOptNum(row[1]), p95: toOptNum(row[2]), p99: toOptNum(row[3]) },
        turnCount,
        canaryErrorRate: canaryCount > 0 ? round4(canaryFail / canaryCount) : null,
      };
    },
    runner
  );
}

/** Estimate real voice-agent LLM/TTS/STT/LiveKit spend from BigQuery turn_metrics & call_events. */
export async function readFinOpsSummaryFromBq(
  windowDays = 30,
  runner?: BqQueryRunner
): Promise<BqFinOpsSummary | null> {
  const env = activeBqEnv();
  const safeDays = Math.max(1, Math.min(90, Math.trunc(windowDays)));
  return cachedQuery(
    `finops:${env}:${safeDays}`,
    async (run) => {
      const sql = `
        WITH turns AS (
          SELECT event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AS is_today,
                 session_hash, user_hash, COALESCE(prompt_tokens, 0) AS pt,
                 COALESCE(prompt_cached_tokens, 0) AS ct, COALESCE(reply_chars, 0) AS rc,
                 COALESCE(user_words, 0) AS uw, COALESCE(agent_words, 0) AS aw
          FROM \`${GCP_PROJECT}.${DATASET}.turn_metrics\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
        ), calls AS (
          SELECT COALESCE(SUM(duration_ms), 0) AS dur FROM \`${GCP_PROJECT}.${DATASET}.call_events\`
          WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
        )
        SELECT COUNT(*), COUNT(DISTINCT session_hash), COUNT(DISTINCT user_hash),
               SUM(pt), SUM(ct), SUM(rc), SUM(uw), SUM(aw),
               SUM(IF(is_today, pt, 0)), SUM(IF(is_today, ct, 0)),
               SUM(IF(is_today, rc, 0)), SUM(IF(is_today, aw, 0)),
               (SELECT dur FROM calls) FROM turns`;
      const row = (
        await run(sql, [envParam(env), intParam('days', safeDays)], QUERY_TIMEOUT_MS)
      )[0];
      if (!row) return null;
      const totalTurns = Math.round(toNum(row[0]));
      if (totalTurns === 0) return null;
      const monthSessions = Math.round(toNum(row[1]));
      const uniqueUsers = Math.round(toNum(row[2]));
      const promptTokens = Math.round(toNum(row[3]));
      const cachedPromptTokens = Math.round(toNum(row[4]));
      const replyChars = Math.round(toNum(row[5]));
      const userWords = Math.round(toNum(row[6]));
      const agentWords = Math.round(toNum(row[7]));
      const llmPrice = PRICING.llm.default;
      const outTokens = agentWords > 0 ? agentWords * 1.35 : replyChars / 4;
      const llmCost =
        (Math.max(0, promptTokens - cachedPromptTokens) / 1000) * llmPrice.inputPer1KTokens +
        (cachedPromptTokens / 1000) * llmPrice.inputPer1KTokens * 0.1 +
        (outTokens / 1000) * llmPrice.outputPer1KTokens;
      const ttsCost = replyChars * PRICING.tts.cartesia.perCharacter;
      const sttCost = (userWords / 140) * PRICING.stt.cartesia.perMinute;
      const totalDurationMs = toNum(row[12]);
      const livekitCost =
        (totalDurationMs > 0 ? totalDurationMs / 60_000 : monthSessions * 3) *
        PRICING.livekit.perMinute;
      const monthCost = llmCost + ttsCost + sttCost + livekitCost;
      const todayPrompt = Math.round(toNum(row[8]));
      const todayCached = Math.round(toNum(row[9]));
      const todayReplyChars = toNum(row[10]);
      const todayOutTokens = toNum(row[11]) > 0 ? toNum(row[11]) * 1.35 : todayReplyChars / 4;
      const todayCost =
        (Math.max(0, todayPrompt - todayCached) / 1000) * llmPrice.inputPer1KTokens +
        (todayCached / 1000) * llmPrice.inputPer1KTokens * 0.1 +
        (todayOutTokens / 1000) * llmPrice.outputPer1KTokens +
        todayReplyChars * PRICING.tts.cartesia.perCharacter;
      return {
        windowDays: safeDays,
        source: 'bigquery',
        todayCost: round4(todayCost),
        monthCost: round4(monthCost),
        monthSessions,
        uniqueUsers,
        totalTurns,
        promptTokens,
        cachedPromptTokens,
        cacheHitRate:
          promptTokens > 0 ? Math.round((cachedPromptTokens / promptTokens) * 1000) / 1000 : 0,
        llmCost: round4(llmCost),
        ttsCost: round4(ttsCost),
        sttCost: round4(sttCost),
        livekitCost: round4(livekitCost),
        avgCostPerConversation: monthSessions > 0 ? round4(monthCost / monthSessions) : 0,
      };
    },
    runner
  );
}

/** Handoff volume over the last 7d from BigQuery call_events. */
export async function readHandoffSummaryFromBq(
  runner?: BqQueryRunner
): Promise<BqHandoffSummary | null> {
  const env = activeBqEnv();
  return cachedQuery(
    `handoffs:${env}`,
    async (run) => {
      const sql = `
        SELECT COALESCE(SUM(handoffs), 0), COUNTIF(handoffs > 0), COUNT(*)
        FROM \`${GCP_PROJECT}.${DATASET}.call_events\`
        WHERE env = @env AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)`;
      const row = (
        await run(sql, [{ name: 'env', type: 'STRING', value: env }], QUERY_TIMEOUT_MS)
      )[0];
      if (!row) return null;
      const totalCalls = Math.round(toNum(row[2]));
      if (totalCalls === 0) return null;
      return {
        totalHandoffs: Math.round(toNum(row[0])),
        callsWithHandoffs: Math.round(toNum(row[1])),
        totalCalls,
        source: 'bigquery',
      };
    },
    runner
  );
}
