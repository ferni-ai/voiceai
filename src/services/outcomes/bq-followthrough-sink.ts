/**
 * Maps a zero-PII LifeOutcomeBqRow onto the existing `ferni_events.followthrough_outcomes`
 * BigQuery table via `emitEvent` (gated on BQ_EVENTS=on, allowlisted in bq-fields.ts).
 *
 * @module services/outcomes/bq-followthrough-sink
 */
import type { Env } from '../../config/env-flag.js';
import { emitEvent } from '../analytics/bq-events.js';
import type { LifeOutcomeBqRow } from './life-outcome-ledger.js';

const DELTA_THRESHOLD = 0.15;

function outcomeForDelta(delta: number): 'improved' | 'declined' | 'steady' {
  if (delta > DELTA_THRESHOLD) return 'improved';
  if (delta < -DELTA_THRESHOLD) return 'declined';
  return 'steady';
}

/** Returns a `bqSink` callback for `recordLifeOutcome` that emits to `followthrough_outcomes`. */
export function createFollowthroughBqSink(
  userId: string,
  entryId: string,
  env: Env = process.env
): (row: LifeOutcomeBqRow) => void {
  return (row: LifeOutcomeBqRow) => {
    emitEvent(
      'followthrough_outcomes',
      {
        item_kind: row.domain === 'wellbeing_checkin' ? 'wellbeing_checkin' : 'life_outcome',
        outcome: outcomeForDelta(row.delta),
        delay_hours: row.horizon_days * 24,
        surfaced_via: row.source === 'micro_checkin' ? 'voice_micro_checkin' : 'after_call',
      },
      { userId, itemId: entryId },
      env
    );
  };
}
