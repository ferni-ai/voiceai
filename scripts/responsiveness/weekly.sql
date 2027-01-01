-- Perceived responsiveness, a real-user number beside the judge (frontier move 18).
-- The after-call taps (src/api/responsiveness) land in eval_results as zero-PII
-- live rows: metric responsiveness_understood / responsiveness_valued, value 0,
-- 0.5 or 1, scenario = the persona, arm after_call. There is no user hash, so
-- this counts answers, not people.
-- One row per ISO week, environment and question: the mean score, the share who
-- answered "yes", and how many answers it rests on. Read a week with fewer than
-- 50 answers as a direction, not a number.
--
--   bq query --use_legacy_sql=false --project_id=johnb-2025 < scripts/responsiveness/weekly.sql
SELECT
  FORMAT_DATE('%G-W%V', DATE(event_ts)) AS week,
  env,
  REPLACE(metric, 'responsiveness_', '') AS question,
  ROUND(AVG(value), 3) AS mean_score,
  ROUND(COUNTIF(value = 1) / COUNT(*), 3) AS yes_share,
  COUNT(*) AS answers
FROM `johnb-2025.ferni_events.eval_results`
WHERE metric IN ('responsiveness_understood', 'responsiveness_valued')
  AND arm = 'after_call'
  AND STARTS_WITH(run_id, 'live-')
  AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 84 DAY)
GROUP BY week, env, question
ORDER BY week DESC, env, question;
