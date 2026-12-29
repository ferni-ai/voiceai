/**
 * What the existing stores say Ferni should follow through on, for the
 * follow-through importer (services/follow-through/import-follow-ups.ts):
 *
 * - pending reminders (bogle_users/{uid}/reminders, status 'pending');
 * - open commitments (bogle_users/{uid}/commitments), parsed by the same
 *   rules the call check-in uses, so sign-offs like "I need to go" stay out;
 * - with `withTasks` (FOLLOW_THROUGH_TASKS), open tasks: productivityData.tasks on the user
 *   doc, pending or in progress, the store the voice task tool and the morning brief read. The
 *   ref is the task id, as the brief's ref names it (morning-brief/default-deps.ts);
 * - with `withDecisions` (FOLLOW_THROUGH_DECISIONS), active decisions from the decision journal
 *   (bogle_users/{uid}/decision_journal), due on their review date (decision-follow-ups.ts);
 * - with `withReasons` (FOLLOW_THROUGH_REASONS), a decision's rationale rides along as the
 *   follow-up's `why`, screened by follow-up-reason.ts. A judged commitment's `why` is asked on
 *   the call check-in (commitment-follow-up.ts) instead: judged rows are call-only, never imported;
 * - follow-up items from the last calls' summaries, only from summaries
 *   checked against the caller's own lines (callerProvenance) and without the
 *   items the assistant raised or the caller disputed: the same rule the
 *   recall threads use (memory/recall/session-recall.ts).
 *
 * Anything about a topic the caller asked Ferni to forget is left out. When
 * that list can't be read, the commitments, tasks and call threads (raw words)
 * are left out too: erring toward silence is the right side of a privacy request.
 * Reminders are the caller's own explicit asks and are kept either way.
 *
 * @module services/stores/follow-through-sources
 */

import type { Firestore } from '@google-cloud/firestore';
import type { FollowUpSources, SourceItem } from '../follow-through/index.js';
import { firestoreCommitmentStore, toOpenCommitment } from '../superhuman/commitment-follow-up.js';
import {
  JUDGED_SOURCE,
  judgedRowText,
  singleWriterFor,
} from '../superhuman/commitment-single-writer.js';
import { plainlyOrdinary } from '../superhuman/ordinary-commitment.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import { hasSecret } from '../superhuman/commitment-span-guard.js';
import { readCallSummaries } from '../../memory/storage/call-summaries.js';
import { forgottenTopicsOrNull } from '../../memory/recall/forget.js';
import { CALLER_PROVENANCE, isForgotten, undisputed } from '../../memory/recall/session-recall.js';
import { isValidTimeZone } from '../../utils/time-zone.js';
import { createLogger } from '../../utils/safe-logger.js';
import { activeDecisions } from './decision-follow-ups.js';

const log = createLogger({ module: 'follow-through-sources' });

/** How many recent summaries' follow-up items to bring in, and how many reminders. */
const SUMMARIES = 3;
const REMINDERS = 50;

const iso = (ms: number | undefined): string | null =>
  ms !== undefined && Number.isFinite(ms) ? new Date(ms).toISOString() : null;

async function pendingReminders(db: Firestore, userId: string): Promise<SourceItem[]> {
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('reminders')
    .where('status', '==', 'pending')
    .limit(REMINDERS)
    .get();
  return snap.docs.flatMap((d) => {
    const r = d.data();
    const text = typeof r.message === 'string' ? r.message.trim() : '';
    const due =
      typeof r.scheduledFor === 'string' && !Number.isNaN(Date.parse(r.scheduledFor))
        ? r.scheduledFor
        : null;
    if (!text || !due) return [];
    return [
      {
        kind: 'reminder' as const,
        text,
        dueAt: new Date(due).toISOString(),
        repeat: null,
        source: { store: 'reminders', ref: d.id },
        ...(isValidTimeZone(r.timezone) ? { zone: r.timezone } : {}),
      },
    ];
  });
}

async function openCommitments(
  userId: string,
  forgotten: readonly string[]
): Promise<SourceItem[]> {
  const docs = await firestoreCommitmentStore.active(userId);
  const judgedOnly = await singleWriterFor(userId);
  return docs.flatMap((d) => {
    const c = toOpenCommitment(d.id, d.data, { judgedOnly });
    // A judged row's resolved statement may not name the person: check its person too.
    if (!c || isForgotten(judgedOnly ? judgedRowText(d.data) : c.statement, forgotten)) return [];
    // A money or credential item is raised only on a call, never in a follow-through text.
    // With JUDGED_ORDINARY_FOLLOW_UPS, a judged one stamped plainly ordinary joins the record.
    if (c.sensitive && !ordinaryJudgedRow(d.data)) return [];
    return [
      {
        kind: 'commitment' as const,
        text: c.statement,
        dueAt: iso(c.targetDate ?? c.followUpAfter),
        repeat: null,
        source: { store: 'commitments', ref: c.id },
      },
    ];
  });
}

/**
 * A judged row the writer stamped plainly ordinary, checked again here against the same fixed
 * rule (ordinary-commitment.ts), with JUDGED_ORDINARY_FOLLOW_UPS on. Seth, 2026-12-29: ordinary
 * promises from calls may show in the app and get a text; money and credentials never.
 */
function ordinaryJudgedRow(data: Record<string, unknown>, env: Env = process.env): boolean {
  if (!flagOn('JUDGED_ORDINARY_FOLLOW_UPS', env)) return false;
  if (data.source !== JUDGED_SOURCE || data.ordinary !== true) return false;
  // Writer's stamp AND a re-check of every field that could be shown (statement, summary, quote,
  // person, why): this can only refuse a row the writer stamped, never stamp one it refused.
  return plainlyOrdinary(true, [judgedRowText(data)]);
}

/**
 * Open tasks (pending or in progress) with a title, not about a forgotten topic.
 * A title holding a secret (the span guard's hasSecret: four or more digits, or a
 * credential word) is left out, as it is for a stored commitment. No word list calls
 * a title safe to send, so a task follow-up is raised on a call only (follow-up-texts.ts).
 */
async function openTasks(
  db: Firestore,
  userId: string,
  forgotten: readonly string[]
): Promise<SourceItem[]> {
  const user = (await db.collection('bogle_users').doc(userId).get()).data();
  const data = user?.productivityData as { tasks?: unknown } | undefined;
  const tasks: unknown[] = Array.isArray(data?.tasks) ? data.tasks : [];
  return tasks.flatMap((t) => {
    if (t === null || typeof t !== 'object') return [];
    const task = t as Record<string, unknown>;
    const text = typeof task.title === 'string' ? task.title.trim() : '';
    const open = task.status === 'pending' || task.status === 'in_progress';
    if (!open || !text || task.id === undefined || isForgotten(text, forgotten)) return [];
    if (hasSecret(text)) return [];
    const due = typeof task.dueDate === 'string' ? Date.parse(task.dueDate) : NaN;
    return [
      {
        kind: 'task' as const,
        text,
        dueAt: iso(Number.isNaN(due) ? undefined : due),
        repeat: null,
        source: { store: 'tasks', ref: String(task.id) },
      },
    ];
  });
}

async function lastCallThreads(
  db: Firestore,
  userId: string,
  forgotten: readonly string[]
): Promise<SourceItem[]> {
  const { docs } = await readCallSummaries(db, userId, { limit: SUMMARIES });
  return docs.flatMap((d) => {
    const data = d.data();
    // A thread is theirs only if the summary checked it against their own lines;
    // a legacy summary with no check is treated as unchecked and left out
    if (data.callerProvenance !== CALLER_PROVENANCE) return [];
    const items: unknown[] = Array.isArray(data.followUpItems) ? data.followUpItems : [];
    // Minus what Ferni raised or they disputed; the ref keeps the stored index, so ids stay put
    const theirs = undisputed(data).followUpItems;
    const kept = new Set(Array.isArray(theirs) ? theirs : []);
    return items.flatMap((item, i) => {
      const text = String(item).trim();
      if (!text || !kept.has(item) || isForgotten(text, forgotten)) return [];
      return [
        {
          kind: 'thread' as const,
          text,
          dueAt: null,
          repeat: null,
          source: { store: 'summaries', ref: `${d.id}:${i}` },
        },
      ];
    });
  });
}

export function createFollowUpSources(
  db: Firestore,
  {
    withTasks = false,
    withDecisions = false,
    withReasons = false,
  }: { withTasks?: boolean; withDecisions?: boolean; withReasons?: boolean } = {}
): FollowUpSources {
  return {
    async itemsFor(userId, now) {
      const forgotten = await forgottenTopicsOrNull(userId);
      const reads: Array<Promise<SourceItem[]>> = [pendingReminders(db, userId)];
      if (forgotten !== null) {
        reads.push(openCommitments(userId, forgotten), lastCallThreads(db, userId, forgotten));
        if (withTasks) reads.push(openTasks(db, userId, forgotten));
        if (withDecisions) reads.push(activeDecisions(db, userId, forgotten, now, withReasons));
      } else log.warn({ userId }, 'Forgotten topics unreadable: importing reminders only');
      const settled = await Promise.allSettled(reads);
      return settled.flatMap((r) => {
        if (r.status === 'fulfilled') return r.value;
        log.warn({ error: String(r.reason), userId }, 'A follow-up source could not be read');
        return [];
      });
    },
  };
}
