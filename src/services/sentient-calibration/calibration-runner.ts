/**
 * Per-user nightly sentient calibration runner (flag-gated, fail-closed, non-throwing).
 *
 * @module services/sentient-calibration/calibration-runner
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import type { BackgroundHoldReader } from '../../utils/minor-care-background-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { HumanAgencySignals } from '../mccl-agency/index.js';
import { evaluateMultiHorizonCalibration } from './calibration-metrics.js';
import {
  checkCalibrationEligibility,
  loadCalibrationInputs,
  persistCalibrationSnapshot,
  type CalibrationBlockReason,
  type CalibrationSnapshotDoc,
} from './calibration-store.js';

const log = createLogger({ module: 'sentient-calibration' });

interface NightlyCalibrationUserOptions {
  readonly db?: Firestore | null;
  readonly env?: Env;
  readonly now?: Date;
  readonly safetyHold?: boolean;
  readonly held?: BackgroundHoldReader;
  readonly agencySignalsOverride?: HumanAgencySignals;
}

type UserCalibrationResult =
  | { readonly status: 'calibrated'; readonly snapshot: CalibrationSnapshotDoc }
  | { readonly status: 'skipped'; readonly reason: CalibrationBlockReason }
  | { readonly status: 'error'; readonly reason: 'unexpected_error' };

/**
 * Runs multi-horizon attribution + calibration for a single user.
 * Fail-closed on flag off, missing db, invalid userId, safety/minor/crisis holds, or erasure.
 * Never throws; isolates per-user errors so nightly batches continue safely.
 */
export async function runNightlyCalibrationForUser(
  userId: unknown,
  opts: NightlyCalibrationUserOptions = {}
): Promise<UserCalibrationResult> {
  const env = opts.env ?? process.env;
  if (!flagOn('SENTIENT_NIGHTLY_CALIBRATION', env)) {
    return { status: 'skipped', reason: 'flag_off' };
  }

  const now = opts.now ?? new Date();
  try {
    const eligibility = await checkCalibrationEligibility(opts.db, userId, {
      safetyHold: opts.safetyHold,
      held: opts.held,
      now,
    });
    if (!eligibility.ok) {
      return { status: 'skipped', reason: eligibility.reason };
    }

    const { db, userId: uid } = eligibility;
    const { predictions, outcomes } = await loadCalibrationInputs(db, uid);
    const summary = evaluateMultiHorizonCalibration({
      predictions,
      outcomes,
      now,
      agencySignalsOverride: opts.agencySignalsOverride,
    });
    const snapshot = await persistCalibrationSnapshot(db, uid, summary, now);

    log.info(
      {
        userId: uid.slice(0, 8),
        samples: snapshot.overall.sampleCount,
        attributedDue: snapshot.attributedDueCount,
        brierScore: snapshot.overall.brierScore,
        ece: snapshot.overall.ece,
        overconfidenceClamped: snapshot.overall.overconfidenceClamped,
        autonomyGuardrailActive: snapshot.agencyGuardrail.autonomyGuardrailActive,
      },
      'Nightly sentient calibration persisted'
    );
    return { status: 'calibrated', snapshot };
  } catch (error) {
    log.warn(
      {
        userId: typeof userId === 'string' ? userId.slice(0, 8) : 'invalid',
        error: String(error),
      },
      'Nightly sentient calibration failed for user'
    );
    return { status: 'error', reason: 'unexpected_error' };
  }
}
