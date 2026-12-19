/**
 * Read a user's recent call summaries for background jobs.
 *
 * Calls save their summary to bogle_users/{uid}/summaries (session-manager
 * endSession → saveSummary). Several background features read
 * bogle_users/{uid}/conversation_summaries instead, which nothing on the live
 * path writes: on prod (2026-10-10) the one real returning user had 315
 * summaries and no conversation_summaries at all, so weekly deep analysis,
 * life trajectory, cross-domain synthesis and the summary indexer had never
 * seen a single call.
 *
 * With LIVE_SUMMARIES=on this reads the live summaries and adds the old field
 * names those readers use (topics, keyMoments, unresolvedThreads, summary),
 * falling back to conversation_summaries if a user has none. Off, it reads
 * conversation_summaries exactly as before. Background jobs only: never call
 * it per turn.
 *
 * LIVE_SUMMARIES is the person's own (personFlagOn): a cohort can set it for
 * them, and these readers run on the UI server or after a call, where
 * process.env is not theirs.
 *
 * @module memory/storage/call-summaries
 */
import { Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import { personFlagOn } from '../../config/person-flag.js';

/** The subset of a Firestore document the readers use. */
export interface SummaryDoc {
  id: string;
  data: () => DocumentData;
}

/** Shaped like a query snapshot so readers swap one line: `.docs.map((d) => d.data())`. */
export interface SummariesRead {
  docs: SummaryDoc[];
}

export interface ReadSummariesOptions {
  limit: number;
  direction?: 'asc' | 'desc';
  /** Include summaries marked with `forgottenAt` (default: false). */
  includeForgotten?: boolean;
}

/** Only what the readers use, so a background job doesn't pull embeddings. */
const LIVE_FIELDS = [
  'timestamp',
  'sessionId',
  'duration',
  'turnCount',
  'mainTopics',
  'keyPoints',
  'emotionalArc',
  'decisionsReached',
  'questionsRemaining',
  'followUpItems',
  // Who raised each item (caller-assertions.ts): threads are served only when checked
  'callerProvenance',
  'assistantRaisedItems',
  'disputedItems',
  'forgottenAt',
] as const;

function strings(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [];
}

/**
 * Live summaries store the timestamp as an ISO string; the readers were written
 * for conversation_summaries' Firestore Timestamp (deep analysis calls
 * .toDate(), and a string made every call look like it happened "now").
 */
function asTimestamp(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : Timestamp.fromDate(new Date(ms));
}

/** A live summary with the old conversation_summaries names and timestamp type added. */
export function withLegacyNames(live: Record<string, unknown>): Record<string, unknown> {
  const keyPoints = strings(live.keyPoints);
  return {
    ...live,
    timestamp: asTimestamp(live.timestamp),
    topics: strings(live.mainTopics),
    keyMoments: keyPoints,
    unresolvedThreads: strings(live.questionsRemaining),
    emotionalArc:
      typeof live.emotionalArc === 'string' && live.emotionalArc ? live.emotionalArc : 'neutral',
    summary: keyPoints.join(' '),
  };
}

/** The user's most recent call summaries, newest first unless asked otherwise. */
export async function readCallSummaries(
  db: Firestore,
  userId: string,
  { limit, direction = 'desc', includeForgotten = false }: ReadSummariesOptions,
  env: Record<string, string | undefined> = process.env
): Promise<SummariesRead> {
  const user = db.collection('bogle_users').doc(userId);
  const legacy = async (): Promise<SummariesRead> => {
    const snap = await user
      .collection('conversation_summaries')
      .orderBy('timestamp', direction)
      .limit(limit)
      .get();
    return {
      docs: includeForgotten ? snap.docs : snap.docs.filter((d) => d.data().forgottenAt == null),
    };
  };
  if (!(await personFlagOn(userId, 'LIVE_SUMMARIES', env))) return legacy();

  const live = await user
    .collection('summaries')
    .select(...LIVE_FIELDS)
    .orderBy('timestamp', direction)
    .limit(limit)
    .get();
  if (live.empty) return legacy();
  return {
    docs: live.docs
      .filter((d) => includeForgotten || d.data().forgottenAt == null)
      .map((d) => {
        const data = withLegacyNames(d.data());
        return { id: d.id, data: () => data };
      }),
  };
}
