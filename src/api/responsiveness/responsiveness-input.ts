/**
 * What the after-call card sends to POST /api/responsiveness (frontier move 18):
 * two taps on Reis's perceived-responsiveness questions, "did Ferni understand
 * you?" and "did you feel valued?". Closed enums and anchored ids only, no free
 * text, so nothing the person said can arrive here.
 *
 * Each answer becomes one row in the existing call_events BigQuery table
 * (event_type responsiveness_understood / responsiveness_valued), with the user
 * and call ids hashed by bq-events.ts. There is no Firestore store, so account
 * deletion and the export have nothing new to cover.
 *
 * @module api/responsiveness/responsiveness-input
 */
import { z } from 'zod';

import type { BqIds, BqRow } from '../../services/analytics/bq-events.js';

export const ANSWERS = ['no', 'somewhat', 'yes'] as const;
export type Answer = (typeof ANSWERS)[number];

/** The answer as call_events.quality_score: 0, 0.5 or 1. */
export const ANSWER_SCORE: Record<Answer, number> = { no: 0, somewhat: 0.5, yes: 1 };

export const QUESTIONS = {
  understood: 'responsiveness_understood',
  valued: 'responsiveness_valued',
} as const;
export type Question = keyof typeof QUESTIONS;

export const responsivenessBodySchema = z.strictObject({
  schema: z.literal(1),
  /** The call's id as the client knows it; hashed before it is stored. */
  call: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
  persona: z.string().regex(/^[a-z0-9-]{1,40}$/),
  understood: z.enum(ANSWERS).optional(),
  valued: z.enum(ANSWERS).optional(),
});
export type ResponsivenessBody = z.infer<typeof responsivenessBodySchema>;

/** One call_events row per question answered; none when neither was. */
export function responsivenessRows(
  userId: string,
  body: ResponsivenessBody
): Array<{ row: BqRow<'call_events'>; ids: BqIds }> {
  return (Object.keys(QUESTIONS) as Question[]).flatMap((q) => {
    const answer = body[q];
    if (!answer) return [];
    return [
      {
        row: {
          event_type: QUESTIONS[q],
          persona: body.persona,
          quality_score: ANSWER_SCORE[answer],
        },
        ids: { userId, sessionId: body.call },
      },
    ];
  });
}
