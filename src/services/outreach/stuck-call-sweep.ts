/**
 * STUCK_CALL_SWEEP: a scheduled_calls row left 'in_progress' is settled.
 *
 * initiateCall marks a row 'in_progress' when it starts a dial, and again with the twilioSid
 * once Twilio takes the call. Twilio's status callback then sets the outcome. When that
 * callback never comes (it was refused for weeks, #2679; or the process died between the
 * two writes), the row stayed 'in_progress' for good, and the member's data export listed
 * a call still under way. The per-minute execute-scheduled-outreach job
 * (background-delivery-jobs.ts) now settles such a row:
 * - with a twilioSid, an hour after its last update: outcome 'unconfirmed' (it may have rung);
 * - without one, three hours after: outcome 'dial_unconfirmed'.
 * The status becomes 'failed' so it is no longer under way, and the outcome says we couldn't
 * confirm it. A settled call is never redialled: it may have rung.
 *
 * Twilio calls back when a call is initiated, rings, is answered and completes, and each
 * callback refreshes updatedAt. So a row an hour past its last update is one whose callbacks
 * were lost, or a call answered and still going an hour later; for that one, its 'completed'
 * callback (handleCallStatusUpdate) replaces the settled status and outcome when it comes.
 *
 * One transaction per row, so a callback that lands first wins. Oldest rows first, 100 a run.
 * Needs the collection-group index scheduled_calls (status, updatedAt).
 *
 * @module services/outreach/stuck-call-sweep
 */
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { flagOn } from '../../config/env-flag.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'StuckCallSweep' });

const HOUR_MS = 60 * 60 * 1000;
/** A call Twilio took: its callbacks refresh updatedAt, so this is an hour of silence. */
export const STUCK_WITH_SID_MS = HOUR_MS;
/** A dial Twilio never confirmed: left longer, in case the second write was only slow. */
export const STUCK_WITHOUT_SID_MS = 3 * HOUR_MS;
const BATCH = 100;

export const stuckCallSweepOn = (): boolean => flagOn('STUCK_CALL_SWEEP');

export interface StuckCallSweep {
  /** Rows settled this run. */
  settled: number;
  /** Rows read but left: changed meanwhile, or a dial still inside its window. */
  left: number;
}

/** The outcome a stuck row is settled with, or none while it may still report. */
export function stuckOutcome(row: Record<string, unknown>, now: Date): string | undefined {
  if (row.status !== 'in_progress' || typeof row.updatedAt !== 'string') return undefined;
  const age = now.getTime() - Date.parse(row.updatedAt);
  if (typeof row.twilioSid === 'string' && row.twilioSid !== '') {
    return age >= STUCK_WITH_SID_MS ? 'unconfirmed' : undefined;
  }
  return age >= STUCK_WITHOUT_SID_MS ? 'dial_unconfirmed' : undefined;
}

/** Settle one row if it is still stuck when read in the transaction. */
async function settle(db: Firestore, ref: DocumentReference, now: Date): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const row = (await tx.get(ref)).data();
    const outcome = row ? stuckOutcome(row, now) : undefined;
    if (!outcome) return false;
    const at = now.toISOString();
    tx.update(
      ref,
      cleanForFirestore({ status: 'failed', outcome, completedAt: at, updatedAt: at })
    );
    return true;
  });
}

/** One sweep; undefined with the flag off (no query, no write). */
export async function sweepStuckCalls(now = new Date()): Promise<StuckCallSweep | undefined> {
  if (!stuckCallSweepOn()) return undefined;
  const db = getFirestoreDb();
  if (!db) return { settled: 0, left: 0 };
  const cutoff = new Date(now.getTime() - STUCK_WITH_SID_MS).toISOString();
  const snap = await db
    .collectionGroup('scheduled_calls')
    .where('status', '==', 'in_progress')
    .where('updatedAt', '<=', cutoff)
    .orderBy('updatedAt')
    .limit(BATCH)
    .get();
  let settled = 0;
  for (const doc of snap.docs) {
    // eslint-disable-next-line no-await-in-loop -- one transaction at a time: rows of one run never contend
    if (await settle(db, doc.ref, now)) settled++;
  }
  const result = { settled, left: snap.size - settled };
  if (snap.size > 0) log.info(result, 'Swept stuck in_progress calls');
  return result;
}
