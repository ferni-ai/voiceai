/**
 * REMINDER_REPEATS: a repeating reminder keeps coming round.
 *
 * recurringReminder saves its rule in bogle_users/{uid}/recurring_reminders and
 * puts the first occurrence on the schedule (createReminder). Nothing read the
 * rules after that, so "every Monday" fired once. With the flag on, each
 * reminder carries its rule's id (`recurringId`), and once the delivery job has
 * settled one (sent, failed or missed; never a text held to a later time) the
 * next occurrence goes on the schedule through createReminder, on the same
 * channel and address the person chose.
 *
 * The rule's `scheduledThrough` is claimed in a transaction first, so two
 * overlapping runs put one next occurrence on the schedule, not two. A rule that
 * was cancelled (`active: false`) or is gone stops the chain.
 *
 * @module services/scheduling/reminder-repeats
 */

import type { Firestore } from 'firebase-admin/firestore';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { nextOccurrence, type RecurrencePattern } from './recurrence.js';
import { createReminder, type ReminderDeliveryMethod } from './reminder-scheduler.js';

const log = createLogger({ module: 'ReminderRepeats' });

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

const rulesOf = (db: Firestore, owner: string) =>
  db.collection('bogle_users').doc(owner).collection('recurring_reminders');

/** Mark a reminder as one occurrence of a rule, so the job can schedule the next. */
export async function tagOccurrence(
  db: Firestore,
  owner: string,
  reminderId: string,
  recurringId: string,
  scheduledFor: number
): Promise<void> {
  await db.collection('bogle_users').doc(owner).collection('reminders').doc(reminderId).update({ recurringId }); // prettier-ignore
  await rulesOf(db, owner).doc(recurringId).update({ scheduledThrough: scheduledFor });
}

/** After an occurrence is settled, put the rule's next one on the schedule. */
export async function scheduleNextRepeat(
  db: Firestore,
  settled: SettledOccurrence,
  now: Date
): Promise<RepeatResult> {
  if (!repeatsOn()) return 'off';
  const recurringId = settled.data.recurringId;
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
  const created = await createReminder({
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
  await db.collection('bogle_users').doc(owner).collection('reminders').doc(created.id).update({ recurringId }); // prettier-ignore
  log.info({ owner, recurringId, reminderId: created.id, next: claim.next }, 'Repeating reminder: next occurrence scheduled'); // prettier-ignore
  return 'scheduled';
}

/** A cancelled rule's occurrence already on the schedule is cancelled too. */
export async function cancelPendingRepeats(
  db: Firestore,
  owner: string,
  recurringId: string
): Promise<number> {
  const reminders = db.collection('bogle_users').doc(owner).collection('reminders');
  const pending = await reminders
    .where('recurringId', '==', recurringId)
    .where('status', '==', 'pending')
    .get();
  await Promise.all(
    pending.docs.map(async (d) => reminders.doc(d.id).update({ status: 'cancelled' }))
  );
  return pending.size;
}
