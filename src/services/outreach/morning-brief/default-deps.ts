/**
 * The real readers and senders behind the morning brief (brief-job.ts).
 * Calendar: getEventsForDay, as the voice tools read it; it takes the server's
 * (UTC) day, so the days either side are read and kept to the person's local
 * date. Reminders: pending, due today, not meant for a contact. Tasks:
 * productivityData.tasks on the user doc, where getTasks' store saves them (its
 * loader caches a person for the life of the process, too stale for this
 * long-running server). Commitments: open ones, less forgotten topics, none
 * when that list can't be read. With FORGET_EVERY_READER on, reminders and
 * tasks about a forgotten topic are left out too (forgottenCheck, read once
 * per brief; no topic source at all leaves them all out).
 *
 * @module services/outreach/morning-brief/default-deps
 */

import { flagOn } from '../../../config/env-flag.js';
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { wallTimeIn } from '../../../utils/time-zone.js';
import { getEventsForDay } from '../../calendar/calendar-service.js';
import { reminderFromDoc } from '../../scheduling/reminder-scheduler.js';
import {
  firestoreCommitmentStore,
  toOpenCommitment,
} from '../../superhuman/commitment-follow-up.js';
import { forgottenTopicsOrNull } from '../../../memory/recall/forget.js';
import { isForgotten } from '../../../memory/recall/session-recall.js';
import { forgetCheckOrClosed, forgottenCheck, remembered } from '../../../memory/index.js';
import { usersWithFlag } from '../../platform/cohort-flags.js';
import { storedTextForOwner } from '../../../tools/domains/proactive/outreach/index.js';
import { judgedRowText, singleWriterFor } from '../../superhuman/commitment-single-writer.js';
import { resolveClaimStore } from '../../../tasks/scheduled/calendar-briefing-job.js';
import { pushUnlessFocusHeld } from '../focus-send-hold.js';
import { firestoreTextStore, sendGuardedText } from '../guarded-text.js';
import { firestoreFollowUpStore } from '../../stores/follow-through-store.js';
import { firestoreItemMentionStore } from '../../stores/item-mentions.js';
import { firestoreBriefItemLedgerStore } from '../../stores/brief-item-ledger.js';
import type { BriefEvent } from './compose.js';
import type { DayItems, MorningBriefDeps } from './brief-job.js';
import { keyOf, type BriefRef, type FreshnessReads } from './freshness.js';

const log = createLogger({ module: 'MorningBriefDeps' });

const DAY_MS = 24 * 60 * 60 * 1000;
const UPCOMING_WINDOW_MS = 48 * 60 * 60 * 1000;
const TASKS = 3;
const COMMITMENTS = 2;
const DEFAULT_TASK_OVERDUE_CUTOFF_DAYS = 7;
const DEFAULT_TASK_UNDATED_TTL_DAYS = 14;

const sameLocalDay = (a: Date, b: Date, zone: string): boolean => {
  const [x, y] = [wallTimeIn(a, zone), wallTimeIn(b, zone)];
  return x.year === y.year && x.month === y.month && x.day === y.day;
};

/** A reader that fails gives nothing, so one bad store doesn't stop the brief. */
async function orNone<T>(what: string, userId: string, read: () => Promise<T[]>): Promise<T[]> {
  return read().catch((error: unknown) => {
    log.warn({ userId, what, error: String(error) }, 'Morning brief source not read');
    return [];
  });
}

async function todaysEvents(userId: string, zone: string, now: Date): Promise<BriefEvent[]> {
  const days = await Promise.all(
    [-DAY_MS, 0, DAY_MS].map((d) => getEventsForDay(userId, new Date(now.getTime() + d)))
  );
  const byId = new Map(days.flat().map((e) => [e.id, e]));
  // Only their own events (Ferni's calendar, ones they organized) and invites they
  // accepted go in by title. Anything else, including unknown, goes by time only:
  // anyone can send an invite, and its title would reach them as a Ferni text.
  return [...byId.values()]
    .filter((e) => e.status !== 'cancelled' && e.ownerResponse !== 'declined')
    .filter((e) => sameLocalDay(e.startTime, now, zone))
    .map((e) => ({
      title: e.title,
      start: e.startTime,
      allDay: e.isAllDay,
      invite: e.ownerResponse !== 'organizer' && e.ownerResponse !== 'accepted',
    }));
}

/** One todo the brief can list: its words and where it lives. */
interface BriefItem {
  readonly text: string;
  readonly ref: BriefRef;
  readonly dueAt?: Date;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

// Each type field set on an item (reminders: kind, type; tasks: category), read on its own:
// a safety value in any of them keeps the item in the brief (freshness.ts).
const kindsOf = (d: Record<string, unknown>): { kinds?: string[] } => {
  const kinds = ['kind', 'type', 'category'].flatMap((field) => str(d[field]) ?? []);
  return kinds.length ? { kinds } : {};
};

// For them, with words, due at a time that parses: one bad due time threw and lost all of Due.
const listable = (r: ReturnType<typeof reminderFromDoc>): boolean =>
  !r.isDirectToContact && r.message.trim() !== '' && !Number.isNaN(r.scheduledFor.getTime());

/** Their pending reminders meant for them (not a contact), soonest first; null with no store. */
async function pendingReminderItems(userId: string): Promise<BriefItem[] | null> {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('reminders')
    .where('status', '==', 'pending')
    .limit(50)
    .get();
  return snap.docs
    .map((d) => ({ r: reminderFromDoc(d.id, d.data()), kinds: kindsOf(d.data()) }))
    .filter(({ r }) => listable(r))
    .sort((a, b) => a.r.scheduledFor.getTime() - b.r.scheduledFor.getTime())
    .map(({ r, kinds }) => ({
      text: r.message,
      dueAt: r.scheduledFor,
      ref: { store: 'reminders', ref: r.id, version: r.scheduledFor.toISOString(), ...kinds },
    }));
}

function positiveDays(raw: string | undefined, fallback: number): number {
  const n = raw !== undefined ? Number(raw.trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  if (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (v as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

const isDismissed = (t: Record<string, unknown>): boolean =>
  t.dismissedAt !== undefined &&
  t.dismissedAt !== null &&
  t.dismissedAt !== '' &&
  t.dismissedAt !== false;

interface RankedTask {
  readonly item: BriefItem;
  readonly isDueSoon: boolean;
  readonly dueMs: number | null;
  readonly activityMs: number;
}

const dueOrLast = (t: RankedTask): number => t.dueMs ?? Infinity;
const isFutureDue = (t: RankedTask, nowMs: number): boolean => t.dueMs !== null && t.dueMs >= nowMs;
const isOverdue = (t: RankedTask, nowMs: number): boolean => t.dueMs !== null && t.dueMs < nowMs;

/** Two tasks both due soon: soonest due first, then the more recently updated. */
function compareDueSoon(a: RankedTask, b: RankedTask): number {
  const dueDiff = dueOrLast(a) - dueOrLast(b);
  return dueDiff !== 0 ? dueDiff : b.activityMs - a.activityMs;
}

/** Equally recent, neither due soon: future before overdue, then soonest future, then latest overdue. */
function compareByDueSide(a: RankedTask, b: RankedTask, nowMs: number): number {
  const aFuture = isFutureDue(a, nowMs);
  if (aFuture !== isFutureDue(b, nowMs)) return aFuture ? -1 : 1;
  if (aFuture) return dueOrLast(a) - dueOrLast(b);
  if (isOverdue(a, nowMs) && isOverdue(b, nowMs)) {
    return (b.dueMs ?? -Infinity) - (a.dueMs ?? -Infinity);
  }
  return 0;
}

function compareRankedTasks(a: RankedTask, b: RankedTask, nowMs: number): number {
  if (a.isDueSoon !== b.isDueSoon) return a.isDueSoon ? -1 : 1;
  if (a.isDueSoon) return compareDueSoon(a, b);
  if (b.activityMs !== a.activityMs) return b.activityMs - a.activityMs;
  return compareByDueSide(a, b, nowMs);
}

/** The windows a task is judged against, read once per run. */
interface TaskWindows {
  readonly now: Date;
  readonly nowMs: number;
  readonly overdueCutoffMs: number;
  readonly undatedTtlMs: number;
  readonly zone: string;
}

const isOpenTitledTask = (
  t: Record<string, unknown>
): t is Record<string, unknown> & { title: string } =>
  (t.status === 'pending' || t.status === 'in_progress') &&
  typeof t.title === 'string' &&
  t.title.trim() !== '';

function isSnoozed(t: Record<string, unknown>, nowMs: number): boolean {
  const snoozedMs = parseMs(t.snoozedUntil);
  return snoozedMs !== null && snoozedMs > nowMs;
}

/** The later of updatedAt and createdAt, whichever parse; null when neither does. */
function latestActivityMs(t: Record<string, unknown>): number | null {
  const updatedMs = parseMs(t.updatedAt);
  const createdMs = parseMs(t.createdAt);
  return updatedMs !== null && createdMs !== null
    ? Math.max(updatedMs, createdMs)
    : (updatedMs ?? createdMs);
}

/** Dated: more than the overdue cutoff past due. Undated: last touched longer ago than its TTL. */
function isPastWindow(dueMs: number | null, activityMs: number | null, w: TaskWindows): boolean {
  if (dueMs !== null) return w.nowMs - dueMs > w.overdueCutoffMs;
  return activityMs !== null && w.nowMs - activityMs > w.undatedTtlMs;
}

const isDueSoonAt = (dueMs: number | null, w: TaskWindows): boolean =>
  dueMs !== null &&
  (sameLocalDay(new Date(dueMs), w.now, w.zone) ||
    (dueMs >= w.nowMs && dueMs <= w.nowMs + UPCOMING_WINDOW_MS));

/** 'skip' when not an open task with a title, 'stale' when dismissed, snoozed or past its window. */
function rankOpenTask(t: Record<string, unknown>, w: TaskWindows): RankedTask | 'skip' | 'stale' {
  if (!isOpenTitledTask(t)) return 'skip';
  if (isDismissed(t) || isSnoozed(t, w.nowMs)) return 'stale';
  const dueMs = parseMs(t.dueDate);
  const activityMs = latestActivityMs(t);
  if (isPastWindow(dueMs, activityMs, w)) return 'stale';
  return {
    item: {
      text: t.title,
      ref: { store: 'tasks', ref: String(t.id), version: str(t.updatedAt) ?? '', ...kindsOf(t) },
    },
    isDueSoon: isDueSoonAt(dueMs, w),
    dueMs,
    activityMs: activityMs ?? 0,
  };
}

/**
 * Open tasks filtered for snooze/dismiss/staleness TTLs, prioritized by:
 * 1) due today / upcoming within 48h (soonest first),
 * 2) most recently updated (`updatedAt` / `createdAt` desc), never oldest-overdue-first.
 */
function partitionOpenTaskItems(
  user: Record<string, unknown>,
  now: Date,
  env: Record<string, string | undefined>,
  zone?: string
): { items: BriefItem[]; staleCount: number } {
  const data = user.productivityData as { tasks?: unknown } | undefined;
  const tasks = Array.isArray(data?.tasks) ? (data.tasks as Array<Record<string, unknown>>) : [];
  const nowMs = now.getTime();
  const w: TaskWindows = {
    now,
    nowMs,
    overdueCutoffMs:
      positiveDays(env.TASK_OVERDUE_CUTOFF_DAYS, DEFAULT_TASK_OVERDUE_CUTOFF_DAYS) * DAY_MS,
    undatedTtlMs: positiveDays(env.TASK_UNDATED_TTL_DAYS, DEFAULT_TASK_UNDATED_TTL_DAYS) * DAY_MS,
    zone: zone ?? 'UTC',
  };
  const ranked: RankedTask[] = [];
  let staleCount = 0;
  for (const t of tasks) {
    const r = rankOpenTask(t, w);
    if (r === 'stale') staleCount++;
    else if (r !== 'skip') ranked.push(r);
  }
  ranked.sort((a, b) => compareRankedTasks(a, b, nowMs));
  return { items: ranked.map((r) => r.item), staleCount };
}

function openTaskItems(
  user: Record<string, unknown>,
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
  zone?: string
): BriefItem[] {
  return partitionOpenTaskItems(user, now, env, zone).items;
}

/** Open task titles: due today/upcoming within 48h first, then most recently updated. */
export function openTasks(
  user: Record<string, unknown>,
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
  zone?: string
): string[] {
  return openTaskItems(user, now, env, zone)
    .slice(0, TASKS)
    .map((t) => t.text);
}

/** Open commitments, less forgotten topics; null when the forget list can't be read. */
async function openCommitments(userId: string): Promise<BriefItem[] | null> {
  const forgotten = await forgottenTopicsOrNull(userId);
  if (!forgotten) return null;
  // COMMITMENT_SINGLE_WRITER (per person, this server serves many): only judged rows,
  // checked against forget requests on every field, person included (judged-commitments.ts).
  const judgedOnly = await singleWriterFor(userId);
  const docs = await firestoreCommitmentStore.active(userId);
  return docs
    .flatMap((d) => {
      const c = toOpenCommitment(d.id, d.data, { judgedOnly });
      const about = judgedOnly ? judgedRowText(d.data) : (c?.statement ?? '');
      // A money or credential item is raised only on a call, never in the brief.
      const ref = { store: 'commitments' as const, ref: d.id, version: '' };
      return c && !c.sensitive && !isForgotten(about, forgotten)
        ? [{ text: c.statement, ref }]
        : [];
    })
    .slice(0, COMMITMENTS);
}

/**
 * Commitments stay out of the text unless MORNING_BRIEF_COMMITMENTS=on: the
 * turn-path capture stored goodbyes and unresolved pronouns ("catch you
 * later", "call her tomorrow") as commitments, and a text read alone can't
 * recover who "her" is. On once the after-call writer is the only source.
 */
export async function readDay(
  userId: string,
  user: Record<string, unknown>,
  zone: string,
  now: Date,
  env: Record<string, string | undefined> = process.env
): Promise<DayItems> {
  const withCommitments = flagOn('MORNING_BRIEF_COMMITMENTS', env);
  const [events, reminders, commitments, forgotten] = await Promise.all([
    orNone('calendar', userId, () => todaysEvents(userId, zone, now)),
    orNone('reminders', userId, async () =>
      ((await pendingReminderItems(userId)) ?? []).filter(
        (r) => r.dueAt && sameLocalDay(r.dueAt, now, zone)
      )
    ),
    // No forget list, no commitments: the privacy-safe side, as on main.
    withCommitments
      ? orNone('commitments', userId, async () => (await openCommitments(userId)) ?? [])
      : [],
    // FORGET_EVERY_READER; a failed check leaves out reminders and tasks, never the day
    forgetCheckOrClosed(forgottenCheck(userId, 'morning-brief', env), 'morning-brief'),
  ]);
  // OWNER_OUTREACH_STORED_TEXT_SCREEN: what calls stored goes in only if it passes the screen
  const screened = (items: BriefItem[]): BriefItem[] =>
    items.filter((t) => storedTextForOwner([t.text], { site: 'morning-brief', userId }, env));
  const kept = (items: BriefItem[]): BriefItem[] => remembered(items, forgotten, (i) => i.text);
  const taskPartition = partitionOpenTaskItems(user, now, env, zone);
  const lists = {
    reminders: screened(kept(reminders)),
    tasks: screened(kept(taskPartition.items).slice(0, TASKS)),
    commitments: screened(commitments),
  };
  // A title shown by name is screened too: a call can put an event on Ferni's own calendar
  // (smart-calendar-tools.ts createEvent, commitments synced to it). One that fails goes by time only.
  const titled = (e: DayItems['events'][number]) =>
    e.invite || storedTextForOwner([e.title], { site: 'morning-brief', userId }, env) ? e : { ...e, invite: true }; // prettier-ignore
  return {
    events: events.map(titled),
    reminders: lists.reminders.map((i) => i.text),
    tasks: lists.tasks.map((i) => i.text),
    commitments: lists.commitments.map((i) => i.text),
    refs: {
      reminders: lists.reminders.map((i) => i.ref),
      tasks: lists.tasks.map((i) => i.ref),
      commitments: lists.commitments.map((i) => i.ref),
    },
    ...(taskPartition.staleCount > 0
      ? { dropped: { 'task-stale': taskPartition.staleCount } }
      : {}),
  };
}

// Open items' current versions by keyOf, read at send time. Null if any store is unread:
// an unread store must not look like every item in it was closed.
async function currentVersions(
  userId: string,
  refs: readonly BriefRef[]
): Promise<Map<string, string> | null> {
  const wanted = new Set(refs.map((r) => r.store));
  const reads: Array<Promise<BriefItem[] | null>> = [];
  if (wanted.has('reminders')) reads.push(pendingReminderItems(userId));
  if (wanted.has('tasks'))
    reads.push(firestoreTextStore.userDoc(userId).then((u) => (u ? openTaskItems(u) : null)));
  if (wanted.has('commitments')) reads.push(openCommitments(userId));
  const lists = await Promise.all(reads);
  const known = lists.filter((l): l is BriefItem[] => l !== null);
  if (known.length < lists.length) return null;
  return new Map(known.flat().map((i) => [keyOf(i.ref), i.ref.version ?? '']));
}

// changedBetween compares stored ISO strings with the bounds' ISO strings, so both bounds are
// real times: a far-future end ('+275760-…' for the largest Date) sorts before '2026-…' and
// matched nothing. The end is now, plus a minute for a clock running ahead of this server.
const LEDGER_FROM = new Date(0);
const CLOCK_SKEW_MS = 60_000;

/** The freshness gate's reads (freshness.ts); each failure is that rule not applying. */
function freshnessReads(): FreshnessReads {
  const mentions = firestoreItemMentionStore();
  return {
    current: (userId, refs) => currentVersions(userId, refs),
    // Everything they have, closed included: a follow-up closed in a call keeps its todo out.
    ledger: async (userId, now) =>
      (await firestoreFollowUpStore()?.changedBetween(
        userId,
        LEDGER_FROM,
        new Date(now.getTime() + CLOCK_SKEW_MS)
      )) ?? null,
    mentions: async (userId, since) => (await mentions?.recent(userId, since)) ?? null,
    consume: async (userId, sources) => mentions?.consume(userId, sources),
  };
}

export async function defaultMorningBriefDeps(): Promise<MorningBriefDeps> {
  return {
    env: process.env,
    cohortUsers: () => usersWithFlag('MORNING_BRIEF'),
    userDoc: (userId) => firestoreTextStore.userDoc(userId),
    readDay,
    claims: await resolveClaimStore(),
    freshness: freshnessReads(),
    ledger: firestoreBriefItemLedgerStore() ?? undefined,
    sendText: (t) => sendGuardedText(t),
    // Ferni's own: waits out a Focus hold (focus-send-hold.ts), as the text does.
    sendPush: (userId, push) => pushUnlessFocusHeld(userId, { ...push, type: 'general' }, 'ferni'),
  };
}
