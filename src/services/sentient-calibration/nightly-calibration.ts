/**
 * Nightly batch runner for multi-horizon sentient calibration.
 * Wired into production memory maintenance behind `SENTIENT_NIGHTLY_CALIBRATION=on`.
 *
 * @module services/sentient-calibration/nightly-calibration
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import type { BackgroundHoldReader } from '../../utils/minor-care-background-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import { LIFE_OUTCOMES_COLLECTION } from '../outcomes/life-outcome-ledger.js';
import { runNightlyCalibrationForUser } from './calibration-runner.js';

const log = createLogger({ module: 'sentient-calibration-batch' });

const DEFAULT_MAX_USERS = 50;
const DEFAULT_BUDGET_MS = 60_000;
const ACTIVE_WINDOW_DAYS = 30;

interface NightlyCalibrationBatchOptions {
  readonly db?: Firestore | null;
  readonly env?: Env;
  readonly now?: Date;
  readonly userIds?: readonly string[];
  readonly maxUsers?: number;
  readonly budgetMs?: number;
  readonly held?: BackgroundHoldReader;
}

export interface NightlyCalibrationBatchResult {
  readonly status: 'off' | 'ran' | 'skipped';
  readonly usersProcessed: number;
  readonly usersCalibrated: number;
  readonly usersSkipped: number;
  readonly usersFailed: number;
  readonly skippedByReason: Record<string, number>;
}

async function listActiveUserIds(db: Firestore, limit: number, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - ACTIVE_WINDOW_DAYS * 86_400_000).toISOString();
  const snap = await db
    .collection(LIFE_OUTCOMES_COLLECTION)
    .select()
    .where('lastContact', '>=', since)
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.id);
}

function emptyBatchResult(
  status: 'off' | 'skipped',
  skippedByReason: Record<string, number> = {}
): NightlyCalibrationBatchResult {
  return {
    status,
    usersProcessed: 0,
    usersCalibrated: 0,
    usersSkipped: 0,
    usersFailed: 0,
    skippedByReason,
  };
}

/**
 * Runs nightly multi-horizon calibration across active users when `SENTIENT_NIGHTLY_CALIBRATION=on`.
 * Default `off`: returns immediately with zero Firestore reads.
 */
export async function runNightlyCalibrationBatch(
  opts: NightlyCalibrationBatchOptions = {}
): Promise<NightlyCalibrationBatchResult> {
  const env = opts.env ?? process.env;
  if (!flagOn('SENTIENT_NIGHTLY_CALIBRATION', env)) return emptyBatchResult('off');

  const db = opts.db !== undefined ? opts.db : getFirestoreDb();
  if (!db) return emptyBatchResult('skipped', { db_unavailable: 1 });

  const now = opts.now ?? new Date();
  const maxUsers = Math.max(1, opts.maxUsers ?? DEFAULT_MAX_USERS);
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  const userIds = opts.userIds
    ? [...new Set(opts.userIds)].slice(0, maxUsers)
    : await listActiveUserIds(db, maxUsers, now);

  const counts = { calibrated: 0, skipped: 0, failed: 0 };
  const skippedByReason: Record<string, number> = {};
  const recordSkip = (reason: string): void => {
    counts.skipped++;
    skippedByReason[reason] = (skippedByReason[reason] ?? 0) + 1;
  };

  for (const userId of userIds) {
    if (Date.now() > deadline) {
      recordSkip('budget_exhausted');
      continue;
    }
    // eslint-disable-next-line no-await-in-loop -- sequential per-user processing bounds Firestore load
    const outcome = await runNightlyCalibrationForUser(userId, { db, env, now, held: opts.held });
    if (outcome.status === 'calibrated') counts.calibrated++;
    else if (outcome.status === 'skipped') recordSkip(outcome.reason);
    else counts.failed++;
  }

  log.info(
    {
      usersProcessed: userIds.length,
      usersCalibrated: counts.calibrated,
      usersSkipped: counts.skipped,
      usersFailed: counts.failed,
    },
    'Nightly sentient calibration batch completed'
  );
  return {
    status: 'ran',
    usersProcessed: userIds.length,
    usersCalibrated: counts.calibrated,
    usersSkipped: counts.skipped,
    usersFailed: counts.failed,
    skippedByReason,
  };
}
