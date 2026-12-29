/**
 * What the after-call card sends to POST /api/responsiveness (frontier move 18):
 * two taps on Reis's perceived-responsiveness questions, "did Ferni understand
 * you?" and "did you feel valued?". Closed enums only, no free text and no ids,
 * so nothing the person said, and nothing that names them or the call, arrives here.
 *
 * Each answer becomes one zero-PII row in the BigQuery eval_results table, the
 * way the live turn flywheel writes its live scores (agents/shared/live-turn-eval-flywheel.ts):
 * run `live-YYYYMMDD-<build>`, scenario = the persona, arm `after_call`, metric
 * responsiveness_understood / responsiveness_valued, value 0, 0.5 or 1. Not
 * call_events: every call_events reader counts a row as a call. No user or call
 * hash, so account deletion and the export have nothing new to cover.
 *
 * @module api/responsiveness/responsiveness-input
 */
import { z } from 'zod';

import { LIVE_EVAL_RUN_PREFIX } from '../../services/analytics/bq-eval-drift.js';
import type { BqRow } from '../../services/analytics/bq-events.js';

const ANSWERS = ['no', 'somewhat', 'yes'] as const;
type Answer = (typeof ANSWERS)[number];

/** The answer as eval_results.value: 0, 0.5 or 1. */
const ANSWER_SCORE: Record<Answer, number> = { no: 0, somewhat: 0.5, yes: 1 };

const QUESTIONS = {
  understood: 'responsiveness_understood',
  valued: 'responsiveness_valued',
} as const;
type Question = keyof typeof QUESTIONS;

const ARM = 'after_call';
const UNKNOWN_BUILD = '000000';

export const responsivenessBodySchema = z.strictObject({
  schema: z.literal(1),
  persona: z.string().regex(/^[a-z0-9-]{1,40}$/),
  understood: z.enum(ANSWERS).optional(),
  valued: z.enum(ANSWERS).optional(),
});
export type ResponsivenessBody = z.infer<typeof responsivenessBodySchema>;

/** One run per UTC day and server build, as the live flywheel names its runs. */
function liveRunId(now: Date, build: string | undefined): string {
  const day = now.toISOString().slice(0, 10).replace(/-/g, '');
  const tail = /^[0-9a-f]{6}/i.exec(build ?? '')?.[0].toLowerCase() ?? UNKNOWN_BUILD;
  return `${LIVE_EVAL_RUN_PREFIX}${day}-${tail}`;
}

/** One eval_results row per question answered; none when neither was. */
export function responsivenessRows(
  body: ResponsivenessBody,
  now: Date = new Date(),
  build: string | undefined = process.env.BUILD_SHA
): Array<BqRow<'eval_results'>> {
  const runId = liveRunId(now, build);
  return (Object.keys(QUESTIONS) as Question[]).flatMap((q) => {
    const answer = body[q];
    if (!answer) return [];
    return [
      {
        run_id: runId,
        scenario: body.persona,
        arm: ARM,
        agent_version: null,
        metric: QUESTIONS[q],
        value: ANSWER_SCORE[answer],
        flags: [],
      },
    ];
  });
}
