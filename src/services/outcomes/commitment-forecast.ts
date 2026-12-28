/**
 * Ferni's forecast that a caller kept a promise, scored at the check-in that answers it.
 *
 * When a commitment check-in is recorded, the forecast is made from the caller's earlier
 * check-ins only (never this answer), saved as an ontology prediction, and resolved at once
 * with the answer: kept 1, partly 0.5, not yet 0. That is prequential scoring, so every
 * forecast is out of sample. Sentient calibration (services/sentient-calibration) then scores
 * the ledger with a Brier skill score against the caller's own base rate; a forecaster earns
 * the right to voice a pattern only where that score is above 0.
 *
 * The first forecaster is the reference: the caller's own kept rate, Beta(1,1)-smoothed. Its
 * skill sits near 0 by design. Smarter forecasters (the slow mind's behaviour prediction) plug
 * in through `forecast` and must beat it on the same ledger.
 *
 * Fails closed: COMMITMENT_FORECAST off means no read and no write. The ontology writer also
 * needs ONTOLOGY_CORE; with it off nothing is saved. Only numbers and the forecaster's name are
 * stored, never the caller's words.
 *
 * @module services/outcomes/commitment-forecast
 */
import type { Firestore } from '@google-cloud/firestore';

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  derivePredictionId,
  firestoreOntologyPredictionStore,
  resolvePredictionOutcome,
  upsertPrediction,
  type OntologyPredictionStore,
  type TerminalPredictionStatus,
} from '../../memory/ontology/index.js';
import { getDb } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CheckInOutcome } from '../follow-through/index.js';
import { loadCalibrationInputs } from '../sentient-calibration/calibration-store.js';
import type { StoredOutcomeEntry } from './life-outcome-ledger.js';

const log = createLogger({ module: 'commitment-forecast' });

export interface KeptForecast {
  /** P(kept), in [0, 1]. */
  readonly p: number;
  /** Earlier check-ins the forecast saw. */
  readonly n: number;
  readonly variance: number;
  /** Short name saved on the prediction, so forecasters can be scored apart. */
  readonly by: string;
}

export type Forecaster = (earlier: readonly number[]) => KeptForecast;

/** The reference forecaster: the caller's own kept rate under a Beta(1,1) prior. */
export function ownBaseRate(earlier: readonly number[]): KeptForecast {
  const n = earlier.length;
  const p = (1 + earlier.reduce((sum, v) => sum + v, 0)) / (2 + n);
  return { p, n, variance: (p * (1 - p)) / (n + 3), by: 'own-base-rate' };
}

const STATUS: Record<CheckInOutcome, TerminalPredictionStatus> = {
  kept: 'confirmed',
  partly: 'partially_confirmed',
  'not-yet': 'falsified',
};
const REALIZED: Record<CheckInOutcome, number> = { kept: 1, partly: 0.5, 'not-yet': 0 };

/** Earlier commitment check-ins from the ledger, oldest first, strictly before `beforeIso`. */
export function earlierCheckIns(
  outcomes: readonly StoredOutcomeEntry[],
  beforeIso: string
): number[] {
  return outcomes
    .filter(
      (o) =>
        o.source === 'follow_through' &&
        o.domain === 'focus_commitments' &&
        o.recordedAt < beforeIso
    )
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
    .map((o) => o.currentValue);
}

export interface CommitmentForecastInput {
  readonly userId: string;
  readonly followUpId: string;
  readonly sessionId: string;
  readonly outcome: CheckInOutcome;
  readonly at: Date;
}

export interface CommitmentForecastDeps {
  readonly db?: Firestore;
  readonly env?: Env;
  readonly store?: OntologyPredictionStore;
  readonly loadOutcomes?: (userId: string) => Promise<readonly StoredOutcomeEntry[]>;
  readonly forecast?: Forecaster;
}

export type CommitmentForecastResult =
  | { readonly status: 'scored'; readonly p: number; readonly n: number }
  | { readonly status: 'flag_off' | 'db_unavailable' | 'not_saved' | 'failed' };

export async function scoreCommitmentForecast(
  input: CommitmentForecastInput,
  deps: CommitmentForecastDeps = {}
): Promise<CommitmentForecastResult> {
  const env = deps.env ?? process.env;
  if (!flagOn('COMMITMENT_FORECAST', env)) return { status: 'flag_off' };
  const db = deps.db ?? getDb();
  if (!db && (!deps.store || !deps.loadOutcomes)) return { status: 'db_unavailable' };
  const store = deps.store ?? firestoreOntologyPredictionStore(db as Firestore);
  const loadOutcomes =
    deps.loadOutcomes ??
    (async (uid: string) => (await loadCalibrationInputs(db as Firestore, uid)).outcomes);
  try {
    const atIso = input.at.toISOString();
    const made = (deps.forecast ?? ownBaseRate)(
      earlierCheckIns(await loadOutcomes(input.userId), atIso)
    );
    // One prediction per follow-up per day, like the ledger entry: a second answer replaces it.
    const day = `${atIso.slice(0, 10)}T00:00:00.000Z`;
    const id = derivePredictionId('Prediction', 'work', day, `checkin|${input.followUpId}`);
    const window = { startAt: atIso, endAt: atIso };
    const saved = await upsertPrediction(
      store,
      input.userId,
      {
        id,
        kind: 'Prediction',
        horizon: 'immediate',
        summary: 'Commitment check-in: promise kept',
        rationale: `${made.by}, n=${made.n}`,
        targetEntityIds: [],
        evidenceClaimIds: [],
        confidence: made.p,
        belief: {
          mean: made.p,
          variance: Math.min(made.variance, 0.25),
          observationCount: made.n,
          calibrationBucket: made.n >= 3 ? 'corroborated_inferred' : 'single_inferred',
        },
        targetWindow: window,
        intervention: {
          channel: 'in_call_opener',
          ownerPersonaId: 'ferni',
          framingHint: 'follow-through check-in',
          optimalWindow: window,
          urgency: 0,
          expectedValue: 0,
          requiresFocusClear: false,
        },
        domain: 'work',
        at: input.at,
      },
      env
    );
    if (!saved.ok) return { status: 'not_saved' };
    const resolved = await resolvePredictionOutcome(
      store,
      input.userId,
      id,
      {
        resolvedAt: atIso,
        outcome: STATUS[input.outcome],
        realizedScore: REALIZED[input.outcome],
        brierError: null,
        evidenceClaimIds: [],
        evidenceSessionId: input.sessionId,
      },
      { at: input.at, env }
    );
    if (!resolved.ok) return { status: 'not_saved' };
    log.info({ by: made.by, n: made.n, p: made.p }, 'Commitment forecast scored');
    return { status: 'scored', p: made.p, n: made.n };
  } catch (err) {
    log.warn({ error: String(err) }, 'Commitment forecast failed');
    return { status: 'failed' };
  }
}
