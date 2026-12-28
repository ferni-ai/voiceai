/**
 * REMINDER_REPEATS: a repeating reminder keeps coming round.
 *
 * recurringReminder saves its rule in bogle_users/{uid}/recurring_reminders and
 * puts the first occurrence on the schedule (createReminder). Nothing read the
 * rules after that, so "every Monday" fired once. With the flag on, each
 * reminder carries its rule's id (`recurringId`), and once the delivery job has
 * settled one (sent, failed or missed; never a text held to a later time) the
 * next occurrence goes on the schedule through the action gate
 * (gatedRepeatReminderCreate), on the same
 * channel and address the person chose.
 *
 * The rule's `scheduledThrough` is claimed in a transaction first, so two
 * overlapping runs put one next occurrence on the schedule, not two. A rule that
 * was cancelled (`active: false`) or is gone stops the chain.
 *
 * @module services/scheduling/reminder-repeats
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { nextOccurrence, type RecurrencePattern } from './recurrence.js';
import { gatedRepeatReminderCreate } from '../actions/index.js';
import type { ReminderDeliveryMethod } from './reminder-scheduler.js';

/** The tool's side reads the rule maths through this module (one import there). */
export { nextOccurrence, type RecurrencePattern } from './recurrence.js';

const log = createLogger({ module: 'ReminderRepeats' });

type RepeatsDb = FirebaseFirestore.Firestore;

/** The few calls the tool's side needs, so any Firestore handle (the memory store's too) fits. */
export interface RepeatsWriteDb {
  collection: (path: string) => { doc: (id: string) => RepeatsUserDoc };
}
interface RepeatsUserDoc {
  collection: (name: string) => RepeatsCollection;
}
interface RepeatsCollection {
  doc: (id: string) => { set: (data: unknown, options?: { merge?: boolean }) => Promise<unknown> };
  where: (field: string, op: string, value: unknown) => RepeatsQuery;
}
interface RepeatsQuery {
  where: (field: string, op: string, value: unknown) => RepeatsQuery;
  get: () => Promise<{ docs: Array<{ id: string }>; size: number }>;
}
const MERGE = { merge: true };

/** The caller's Firestore cleaner (utils/firestore-utils cleanForFirestore), passed in so L3 needs no L1 import. */
export type FirestoreCleaner = <T>(data: T) => T;

export const repeatsOn = (): boolean => flagOn('REMINDER_REPEATS');

/** What the settled occurrence says about where the next one goes. */
export interface SettledOccurrence {
  owner: string;
  reminderId: string;
  data: Record<string, unknown>;
}

export type RepeatResult = 'scheduled' | 'not_repeating' | 'stopped' | 'already' | 'off';

interface RuleDoc {
  active?: boolean;
  message?: string;
  pattern?: RecurrencePattern;
  time?: string;
  timezone?: string;
  scheduledThrough?: number;
}

const rulesOf = (db: RepeatsDb, owner: string): FirebaseFirestore.CollectionReference =>
  db.collection('bogle_users').doc(owner).collection('recurring_reminders');

export interface Occurrence {
  owner: string;
  reminderId: string;
  recurringId: string;
  scheduledFor: number;
}

/** Mark a reminder as one occurrence of a rule, so the job can schedule the next. */
export async function tagOccurrence(
  db: RepeatsWriteDb,
  cleanForFirestore: FirestoreCleaner,
  { owner, reminderId, recurringId, scheduledFor }: Occurrence
): Promise<void> {
  const user = db.collection('bogle_users').doc(owner);
  await user.collection('reminders').doc(reminderId).set(cleanForFirestore({ recurringId }), MERGE);
  await user.collection('recurring_reminders').doc(recurringId).set(cleanForFirestore({ scheduledThrough: scheduledFor }), MERGE); // prettier-ignore
}

/** After an occurrence is settled, put the rule's next one on the schedule. */
export async function scheduleNextRepeat(
  db: RepeatsDb,
  cleanForFirestore: FirestoreCleaner,
  settled: SettledOccurrence,
  now: Date
): Promise<RepeatResult> {
  if (!repeatsOn()) return 'off';
  const { recurringId } = settled.data;
  if (typeof recurringId !== 'string' || !recurringId) return 'not_repeating';
  const { owner } = settled;
  const ruleRef = rulesOf(db, owner).doc(recurringId);
  const firedAt = Date.parse(String(settled.data.scheduledFor ?? ''));
  const claim = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ruleRef);
    const rule = snap.data() as RuleDoc | undefined;
    if (!rule || rule.active !== true || !rule.pattern || !rule.time) return 'stopped' as const;
    const zone = rule.timezone || 'Etc/UTC';
    const prev = Number.isNaN(firedAt) ? undefined : firedAt;
    const next = nextOccurrence(rule.pattern, rule.time, zone, now, prev);
    if (next === null) return 'stopped' as const;
    if ((rule.scheduledThrough ?? 0) >= next) return 'already' as const;
    tx.update(ruleRef, { scheduledThrough: next, nextOccurrence: next, lastTriggered: now.getTime() }); // prettier-ignore
    return { next, zone, message: rule.message };
  });
  if (typeof claim === 'string') {
    log.info({ owner, recurringId, result: claim }, 'Repeating reminder: no next occurrence');
    return claim;
  }
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
  const createdId = await gatedRepeatReminderCreate({
    userId: owner,
    message: claim.message ?? str(settled.data.message) ?? '',
    scheduledFor: new Date(claim.next),
    timezone: claim.zone,
    deliveryMethod: (str(settled.data.deliveryMethod) ?? 'in_app') as ReminderDeliveryMethod,
    deliveryAddress: str(settled.data.deliveryAddress) ?? '',
    addressSource: settled.data.addressSource === 'verified-own' ? 'verified-own' : undefined,
    createdBy: str(settled.data.createdBy),
    personaId: str(settled.data.personaId),
  });
  if (!createdId) {
    log.warn({ owner, recurringId }, 'Repeating reminder: the action gate refused the next occurrence'); // prettier-ignore
    return 'stopped';
  }
  await db.collection('bogle_users').doc(owner).collection('reminders').doc(createdId).update(cleanForFirestore({ recurringId })); // prettier-ignore
  log.info({ owner, recurringId, reminderId: createdId, next: claim.next }, 'Repeating reminder: next occurrence scheduled'); // prettier-ignore
  return 'scheduled';
}

/** A cancelled rule's occurrence already on the schedule is cancelled too. */
export async function cancelPendingRepeats(
  db: RepeatsWriteDb,
  cleanForFirestore: FirestoreCleaner,
  owner: string,
  recurringId: string
): Promise<number> {
  const reminders = db.collection('bogle_users').doc(owner).collection('reminders');
  const pending = await reminders
    .where('recurringId', '==', recurringId)
    .where('status', '==', 'pending')
    .get();
  await Promise.all(
    pending.docs.map(async (d) =>
      reminders.doc(d.id).set(cleanForFirestore({ status: 'cancelled' }), MERGE)
    )
  );
  return pending.size;
}
