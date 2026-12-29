-- Perceived responsiveness, a real-user number beside the judge (frontier move 18).
-- The after-call taps (src/api/responsiveness) land in call_events as
-- responsiveness_understood / responsiveness_valued, quality_score 0, 0.5 or 1.
-- One row per ISO week, environment and question: the mean score, the share who
-- answered "yes", and how many people and answers it rests on. Read a week with
-- fewer than 30 people as a direction, not a number.
--
--   bq query --use_legacy_sql=false --project_id=johnb-2025 < scripts/responsiveness/weekly.sql
SELECT
  FORMAT_DATE('%G-W%V', DATE(event_ts)) AS week,
  env,
  REPLACE(event_type, 'responsiveness_', '') AS question,
  ROUND(AVG(quality_score), 3) AS mean_score,
  ROUND(COUNTIF(quality_score = 1) / COUNT(*), 3) AS yes_share,
  COUNT(DISTINCT user_hash) AS people,
  COUNT(*) AS answers
FROM `johnb-2025.ferni_events.call_events`
WHERE event_type IN ('responsiveness_understood', 'responsiveness_valued')
  AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 84 DAY)
GROUP BY week, env, question
ORDER BY week DESC, env, question;
