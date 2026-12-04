/**
 * Reads what a simulated call left behind, through the production read paths and the same
 * Firestore getters the tools wrote through (#4667). Point those getters at an in-memory store
 * for unit cases, or at a dev database for a live run.
 *
 * Only what was persisted counts: the calendar's in-process cache is dropped first, so an event
 * the store kept in memory but failed to save is not "booked".
 *
 * @module scripts/tool-state-eval/observe
 */
import { clearUserCache, getEvents } from '../../src/services/calendar/unified-calendar-store.js';
import { reminderFromDoc } from '../../src/services/scheduling/reminder-scheduler.js';
import { getFirestoreDb } from '../../src/services/superhuman/firestore-utils.js';
import { quickNotes } from '../../src/tools/domains/simple-utilities/shared-state.js';
import type { ObservedState } from './state-check.js';

/**
 * The user's persisted events between from and to, every reminder or queued call, and the quick
 * notes (those live in process memory for the call; there is no store behind them).
 */
export async function observeState(userId: string, from: Date, to: Date): Promise<ObservedState> {
  clearUserCache(userId);
  const events = (await getEvents(userId, from, to)).map((e) => ({
    title: e.title,
    start: e.startTime,
    end: e.endTime,
  }));
  const db = getFirestoreDb();
  const docs = db
    ? (await db.collection('bogle_users').doc(userId).collection('reminders').get()).docs
    : [];
  const reminders = docs.map((d) => {
    const r = reminderFromDoc(d.id, d.data() ?? {});
    return { deliveryMethod: r.deliveryMethod, scheduledFor: r.scheduledFor, status: r.status };
  });
  const notes = (quickNotes.get(userId) ?? []).map((n) => n.note);
  return { events, reminders, notes };
}
