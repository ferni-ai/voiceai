/**
 * Transcript cleanup: deletes conversations, group sessions and call summaries
 * older than their retention periods. OFF unless TRANSCRIPT_CLEANUP is on.
 *
 * Off by default because the privacy policy (ferni.ai/privacy) keeps
 * conversation history for the life of the account, and Ferni tells people
 * deleting their account is what erases it. Turn it on only together with a
 * policy that names the retention period.
 *
 * Until 2026-10-18 the job compared the call and summary dates, which are
 * stored as Firestore Timestamps, with ISO strings. Firestore never orders a
 * Timestamp against a string, so those two queries matched nothing and the
 * job deleted no transcripts while reporting success. Group sessions store
 * startedAt as an ISO string, so that query did match. It now compares each
 * field with the type its writer stores, and deletes only documents under
 * bogle_users/{uid}.
 *
 * @module tasks/scheduled/transcript-cleanup-job
 */

import {
  GROUP_TRANSCRIPT_RETENTION_DAYS,
  SUMMARY_RETENTION_DAYS,
  TRANSCRIPT_RETENTION_DAYS,
} from '../../services/session/constants.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import { runFirestoreQuery } from '../../utils/firestore-query.js';
import { ScheduledJob, type BaseJobConfig, type JobContext } from './base-job.js';

type AdminFirestore = ReturnType<
  typeof import('../../utils/firebase-admin-app.js').getAdminFirestore
>;

interface UserOwnedDocRef {
  path?: string;
  parent: { parent: { id: string; parent: { id: string } } | null };
}

function daysAgo(now: Date, days: number): Date {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - days);
  return cutoff;
}

export interface TranscriptCleanupJobConfig extends BaseJobConfig {
  /** Retention period for transcripts in days (default: from env or 90) */
  transcriptRetentionDays: number;
  /** Retention period for summaries in days (default: from env or 365) */
  summaryRetentionDays: number;
  /** Retention period for group transcripts in days (default: from env or 180) */
  groupTranscriptRetentionDays: number;
  /** Maximum documents to delete per run (default: 500) */
  maxDeletesPerRun: number;
  /** Maximum users to process per run (default: 100) */
  maxUsersPerRun: number;
}

export interface TranscriptCleanupJobResult extends Record<string, unknown> {
  transcriptsDeleted: number;
  summariesDeleted: number;
  liveSummariesDeleted: number;
  groupTranscriptsDeleted: number;
  usersProcessed: number;
  bytesRecovered: number;
  /** False when TRANSCRIPT_CLEANUP is off and nothing was looked at. */
  enabled: boolean;
}

/** Whether the cleanup may delete anything (TRANSCRIPT_CLEANUP, off by default). */
export function transcriptCleanupOn(env: Env = process.env): boolean {
  return flagOn('TRANSCRIPT_CLEANUP', env);
}

/** Only a person's own records, bogle_users/{uid}/<collection>/{id}, never a same-named collection elsewhere. */
function underUser(ref: { parent: { parent: { parent: { id: string } } | null } }): boolean {
  return ref.parent.parent?.parent.id === 'bogle_users';
}

/**
 * Transcript Cleanup Job (see the module comment: off unless TRANSCRIPT_CLEANUP is on).
 *
 * Environment Variables, used only when it is on:
 * - TRANSCRIPT_RETENTION_DAYS: Raw transcript retention (default: 90)
 * - SUMMARY_RETENTION_DAYS: Conversation summary retention (default: 365)
 * - GROUP_TRANSCRIPT_RETENTION_DAYS: Group conversation retention (default: 180)
 */
export class TranscriptCleanupJob extends ScheduledJob<
  TranscriptCleanupJobConfig,
  TranscriptCleanupJobResult
> {
  readonly name = 'TranscriptCleanupJob';
  readonly defaultConfig: TranscriptCleanupJobConfig = {
    dryRun: false,
    transcriptRetentionDays: TRANSCRIPT_RETENTION_DAYS,
    summaryRetentionDays: SUMMARY_RETENTION_DAYS,
    groupTranscriptRetentionDays: GROUP_TRANSCRIPT_RETENTION_DAYS,
    maxDeletesPerRun: 500,
    maxUsersPerRun: 100,
  };

  protected async execute(
    config: TranscriptCleanupJobConfig,
    ctx: JobContext
  ): Promise<TranscriptCleanupJobResult> {
    if (!transcriptCleanupOn()) {
      ctx.log.info(
        {},
        'Transcript cleanup is off (TRANSCRIPT_CLEANUP): conversation history is kept for the life of the account'
      );
      return {
        transcriptsDeleted: 0,
        summariesDeleted: 0,
        liveSummariesDeleted: 0,
        groupTranscriptsDeleted: 0,
        usersProcessed: 0,
        bytesRecovered: 0,
        enabled: false,
      };
    }

    ctx.log.info(
      {
        transcriptRetentionDays: config.transcriptRetentionDays,
        summaryRetentionDays: config.summaryRetentionDays,
        groupTranscriptRetentionDays: config.groupTranscriptRetentionDays,
      },
      'Starting transcript cleanup with TTL configuration'
    );

    let transcriptsDeleted = 0;
    let summariesDeleted = 0;
    let liveSummariesDeleted = 0;
    let groupTranscriptsDeleted = 0;
    let usersProcessed = 0;

    try {
      const { getAdminFirestore } = await import('../../utils/firebase-admin-app.js');
      const db = getAdminFirestore();

      // Calculate cutoff dates
      const now = new Date();
      const transcriptCutoff = daysAgo(now, config.transcriptRetentionDays);
      const summaryCutoff = daysAgo(now, config.summaryRetentionDays);
      const groupCutoff = daysAgo(now, config.groupTranscriptRetentionDays);

      ctx.log.info(
        {
          transcriptCutoff: transcriptCutoff.toISOString(),
          summaryCutoff: summaryCutoff.toISOString(),
          groupCutoff: groupCutoff.toISOString(),
        },
        'Cleanup cutoff dates'
      );

      // 1. Clean up old conversations from bogle_users/{userId}/conversations
      const conversationsSnapshot = await runFirestoreQuery(
        db
          .collectionGroup('conversations')
          // startedAt is a Timestamp (realtime-memory startConversation): compare with a Date
          .where('startedAt', '<', transcriptCutoff)
          .limit(config.maxDeletesPerRun),
        { context: 'TranscriptCleanupJob conversations' }
      );

      for (const doc of conversationsSnapshot.docs) {
        if (!underUser(doc.ref)) continue;
        ctx.counters.processed++;
        if (config.dryRun) {
          ctx.log.debug({ docId: doc.id }, 'DRY RUN: Would delete conversation');
          ctx.counters.skipped++;
          continue;
        }

        try {
          // Delete the conversation, its turns and its CALL_TIMELINE docs (call-timeline.ts)
          const turnsSnapshot = await doc.ref.collection('turns').get();
          const timelineSnapshot = await doc.ref.collection('timeline').get();
          const batch = db.batch();

          for (const child of [...turnsSnapshot.docs, ...timelineSnapshot.docs]) {
            batch.delete(child.ref);
          }
          batch.delete(doc.ref);

          await batch.commit();
          transcriptsDeleted++;
          ctx.counters.success++;
        } catch (error) {
          ctx.counters.errors++;
          ctx.log.warn({ error: String(error), docId: doc.id }, 'Failed to delete conversation');
        }
      }

      // 2. Clean up old group sessions
      const groupSessionsSnapshot = await runFirestoreQuery(
        db
          .collectionGroup('group_sessions')
          // group sessions store startedAt as an ISO string (group-conversation-firestore.ts)
          .where('startedAt', '<', groupCutoff.toISOString())
          .limit(config.maxDeletesPerRun),
        { context: 'TranscriptCleanupJob group_sessions' }
      );

      for (const doc of groupSessionsSnapshot.docs) {
        if (!underUser(doc.ref)) continue;
        ctx.counters.processed++;
        if (config.dryRun) {
          ctx.log.debug({ docId: doc.id }, 'DRY RUN: Would delete group session');
          ctx.counters.skipped++;
          continue;
        }

        try {
          // Delete transcript subcollection
          const transcriptSnapshot = await doc.ref.collection('transcript').get();
          const actionItemsSnapshot = await doc.ref.collection('action_items').get();
          const batch = db.batch();

          for (const sub of transcriptSnapshot.docs) {
            batch.delete(sub.ref);
          }
          for (const sub of actionItemsSnapshot.docs) {
            batch.delete(sub.ref);
          }
          batch.delete(doc.ref);

          await batch.commit();
          groupTranscriptsDeleted++;
          ctx.counters.success++;
        } catch (error) {
          ctx.counters.errors++;
          ctx.log.warn({ error: String(error), docId: doc.id }, 'Failed to delete group session');
        }
      }

      // 3. Clean up old conversation summaries from bogle_users/{userId}/conversation_summaries
      const summariesSnapshot = await runFirestoreQuery(
        db
          .collectionGroup('conversation_summaries')
          // createdAt is a Timestamp (summarization-worker.ts): compare with a Date
          .where('createdAt', '<', summaryCutoff)
          .limit(config.maxDeletesPerRun),
        { context: 'TranscriptCleanupJob conversation_summaries' }
      );

      for (const doc of summariesSnapshot.docs) {
        if (!underUser(doc.ref)) continue;
        ctx.counters.processed++;
        if (config.dryRun) {
          ctx.log.debug({ docId: doc.id }, 'DRY RUN: Would delete old summary');
          ctx.counters.skipped++;
          continue;
        }

        try {
          await doc.ref.delete();
          summariesDeleted++;
          ctx.counters.success++;
        } catch (error) {
          ctx.counters.errors++;
          ctx.log.warn({ error: String(error), docId: doc.id }, 'Failed to delete summary');
        }
      }

      // 4. Clean up old live call summaries from bogle_users/{userId}/summaries (365-day retention)
      const liveSummaryPass = await this.cleanupLiveSummaries(db, summaryCutoff, config, ctx);
      liveSummariesDeleted = liveSummaryPass.deleted;
      summariesDeleted += liveSummariesDeleted;

      usersProcessed = countUniqueUsers([
        ...conversationsSnapshot.docs,
        ...groupSessionsSnapshot.docs,
        ...summariesSnapshot.docs,
        ...liveSummaryPass.docs,
      ]);
    } catch (error) {
      ctx.log.error(
        { error: error instanceof Error ? error.name : 'unknown' },
        'Transcript cleanup failed'
      );
      ctx.counters.errors++;
    }

    ctx.log.info(
      {
        transcriptsDeleted,
        summariesDeleted,
        liveSummariesDeleted,
        groupTranscriptsDeleted,
        usersProcessed,
        dryRun: config.dryRun,
      },
      'Transcript cleanup complete'
    );

    return {
      transcriptsDeleted,
      summariesDeleted,
      liveSummariesDeleted,
      groupTranscriptsDeleted,
      usersProcessed,
      bytesRecovered: 0, // Would need document size tracking to calculate
      enabled: true,
    };
  }

  /**
   * Expire live call summaries under bogle_users/{uid}/summaries past summaryRetentionDays.
   * Uses the summaries.timestamp COLLECTION_GROUP index and checks both ISO string and
   * Timestamp values under a single maxDeletesPerRun bound, logging zero PII.
   */
  private async cleanupLiveSummaries(
    db: AdminFirestore,
    summaryCutoff: Date,
    config: TranscriptCleanupJobConfig,
    ctx: JobContext
  ): Promise<{ deleted: number; docs: Array<{ id: string; ref: UserOwnedDocRef }> }> {
    const budget = Math.max(0, config.maxDeletesPerRun);
    if (budget === 0) return { deleted: 0, docs: [] };

    const isoSnap = await runFirestoreQuery(
      db
        .collectionGroup('summaries')
        .where('timestamp', '<', summaryCutoff.toISOString())
        .limit(budget),
      { context: 'TranscriptCleanupJob summaries (iso)' }
    );

    const seen = new Set<string>();
    const docs: typeof isoSnap.docs = [];
    const docKey = (d: (typeof isoSnap.docs)[number]): string =>
      d.ref.path ?? `${d.ref.parent.parent?.id ?? ''}/${d.id}`;

    for (const d of isoSnap.docs) {
      const k = docKey(d);
      if (!seen.has(k)) {
        seen.add(k);
        docs.push(d);
      }
    }

    const remaining = Math.max(0, budget - docs.length);
    if (remaining > 0) {
      const tsSnap = await runFirestoreQuery(
        db.collectionGroup('summaries').where('timestamp', '<', summaryCutoff).limit(remaining),
        { context: 'TranscriptCleanupJob summaries (timestamp)' }
      );
      for (const d of tsSnap.docs) {
        const k = docKey(d);
        if (!seen.has(k)) {
          seen.add(k);
          docs.push(d);
        }
      }
    }

    let deleted = 0;
    for (const doc of docs) {
      if (!underUser(doc.ref)) continue;
      ctx.counters.processed++;
      if (config.dryRun) {
        ctx.log.debug({ docId: doc.id }, 'DRY RUN: Would delete old live summary');
        ctx.counters.skipped++;
        continue;
      }

      try {
        // eslint-disable-next-line no-await-in-loop
        await doc.ref.delete();
        deleted++;
        ctx.counters.success++;
      } catch (error) {
        ctx.counters.errors++;
        ctx.log.warn(
          { error: error instanceof Error ? error.name : 'unknown', docId: doc.id },
          'Failed to delete live summary'
        );
      }
    }

    return { deleted, docs };
  }
}

function countUniqueUsers(docs: ReadonlyArray<{ ref: UserOwnedDocRef }>): number {
  const userIds = new Set<string>();
  for (const doc of docs) {
    if (!underUser(doc.ref)) continue;
    const parentId = doc.ref.parent.parent?.id;
    if (parentId) userIds.add(parentId);
  }
  return userIds.size;
}
