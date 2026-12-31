/**
 * Decisions the caller logged (logDecision, bogle_users/{uid}/decision_journal) whose review
 * date has come, as follow-up sources (FOLLOW_THROUGH_DECISIONS, frontier move 36): "how did
 * the move turn out?" on a call after the date, the way a friend checks back on a big choice.
 *
 * Only once the date has passed, and then undated (`dueAt: null`): the next call's opener may
 * ask it, and it expires 14 days after it came in if no call does (right-moment.ts). A dated
 * row would expire two days after its date, so a caller who didn't ring that week would never
 * be asked. A decision is imported after the first call past its date and asked on the next.
 *
 * Left out: decisions already reviewed, without a readable review date, about a topic the
 * caller asked Ferni to forget, or holding a secret (four or more digits or a credential word,
 * the span guard's rule). Call-only: the follow-up text job never texts the `decisions` source.
 *
 * @module services/stores/decision-follow-ups
 */

import type { Firestore } from '@google-cloud/firestore';
import type { SourceItem } from '../follow-through/index.js';
import { hasSecret } from '../superhuman/commitment-span-guard.js';
import { isForgotten } from '../../memory/recall/session-recall.js';
import { screenedReason } from './follow-up-reason.js';

const DECISIONS_SOURCE = 'decisions';
const DECISIONS = 50;
/** Longest decision text carried into a follow-up; the journal's own field is unbounded. */
const MAX_DECISION_CHARS = 160;

/** The follow-up's words: the caller's decision as they logged it, asked as a check-back. */
function decisionFollowUpText(decision: string): string {
  return `How it turned out after they decided: ${decision}`;
}

export async function activeDecisions(
  db: Firestore,
  userId: string,
  forgotten: readonly string[],
  now: Date,
  withReasons = false
): Promise<SourceItem[]> {
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('decision_journal')
    .where('status', '==', 'active')
    .limit(DECISIONS)
    .get();
  return snap.docs.flatMap((d) => {
    const e = d.data();
    const decision = typeof e.decision === 'string' ? e.decision.trim() : '';
    const reviewAt = typeof e.reviewAt === 'string' ? Date.parse(e.reviewAt) : NaN;
    if (!decision || decision.length > MAX_DECISION_CHARS) return [];
    if (Number.isNaN(reviewAt) || reviewAt > now.getTime()) return [];
    if (isForgotten(decision, forgotten) || hasSecret(decision)) return [];
    const why = withReasons ? screenedReason(e.rationale, forgotten) : undefined;
    return [
      {
        kind: 'thread' as const,
        text: decisionFollowUpText(decision),
        dueAt: null,
        repeat: null,
        source: { store: DECISIONS_SOURCE, ref: d.id },
        ...(why && { why }),
      },
    ];
  });
}
