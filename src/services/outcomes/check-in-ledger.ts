/**
 * A commitment check-in's outcome as one life-outcome ledger entry
 * (`bogle_users/{uid}/life_outcomes`, domain focus_commitments, source follow_through).
 *
 * The caller promised something (baseline 1) and at the check-in said it was kept (1),
 * partly done (0.5) or not yet (0). Numbers only: their words stay on the follow-up
 * (follow-through/check-in-outcome.ts), never here. One entry per follow-up per day, so
 * a second answer the same day replaces the first. Fails closed: LIFE_OUTCOME_LEDGER off
 * (no read at all), no life-outcome consent, or a minor-care hold on this caller.
 *
 * @module services/outcomes/check-in-ledger
 */
import type { Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import { writeHeld } from '../../utils/minor-care.js';
import type { CheckInOutcome } from '../follow-through/index.js';
import { readCheckinState, type CheckinState } from './checkin-state-store.js';
import { scoreCommitmentForecast, type CommitmentForecastDeps } from './commitment-forecast.js';
import { recordLifeOutcome } from './life-outcome-ledger.js';

const VALUE: Record<CheckInOutcome, number> = { kept: 1, partly: 0.5, 'not-yet': 0 };

export interface CheckInLedgerInput {
  readonly userId: string;
  readonly followUpId: string;
  readonly sessionId: string;
  readonly outcome: CheckInOutcome;
  readonly at: Date;
}

export interface CheckInLedgerDeps {
  readonly db?: Firestore;
  readonly env?: Env;
  readonly readState?: (userId: string) => Promise<CheckinState>;
  readonly held?: (userId: string, sessionId: string) => boolean;
  /** COMMITMENT_FORECAST: score Ferni's forecast once the answer is in the ledger. */
  readonly forecast?: CommitmentForecastDeps;
}

export type CheckInLedgerResult =
  'recorded' | 'flag_off' | 'unconsented' | 'minor_care_hold' | 'not_recorded';

/** `checkin_<follow-up id>_<yyyymmdd>`, inside the ledger's 64-char id rule. */
function entryIdFor(followUpId: string, at: Date): string {
  const day = at.toISOString().slice(0, 10).replace(/-/g, '');
  return `checkin_${followUpId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 46)}_${day}`;
}

/**
 * Whether this call keeps none of the caller's words (minor care, crisis hold): the check-in's
 * answer is then not saved on the follow-up and nothing goes to the ledger.
 */
export function checkInWordsHeld(
  userId: string,
  sessionId?: string,
  env: Env = process.env
): boolean {
  return writeHeld(userId, sessionId, env);
}

export async function recordCheckInOutcome(
  input: CheckInLedgerInput,
  deps: CheckInLedgerDeps = {}
): Promise<CheckInLedgerResult> {
  const env = deps.env ?? process.env;
  if (!flagOn('LIFE_OUTCOME_LEDGER', env)) return 'flag_off';
  const held = deps.held ?? ((uid, sid) => writeHeld(uid, sid, env));
  if (held(input.userId, input.sessionId)) return 'minor_care_hold';
  const state = await (deps.readState ?? (async (uid) => readCheckinState(uid, deps.db)))(
    input.userId
  );
  if (!state.consented) return 'unconsented';
  const res = await recordLifeOutcome(
    {
      userId: input.userId,
      entryId: entryIdFor(input.followUpId, input.at),
      domain: 'focus_commitments',
      horizonDays: 30,
      source: 'follow_through',
      baselineValue: 1,
      currentValue: VALUE[input.outcome],
      sampleDays: 1,
      recordedAt: input.at.toISOString(),
      consented: true,
      minorHeld: false,
    },
    { db: deps.db, env }
  );
  if (res.status !== 'recorded') return 'not_recorded';
  await scoreCommitmentForecast(input, { db: deps.db, env, ...deps.forecast });
  return 'recorded';
}
