/**
 * Between-call follow-up on what callers said they'd do (COACH_FOLLOW_THROUGH).
 *
 * The old query in superhuman-jobs.ts asked for `dueDate` and `description`,
 * which no writer sets (commitment-keeper.ts writes `followUpAfter` and
 * `statement`), so it never matched. This reads the fields that are written.
 *
 * @module api/scheduled-jobs/commitment-push
 */

import {
  dueForPush,
  firestoreCommitmentStore,
  toOpenCommitment,
  youSaidYoud,
  type CommitmentStore,
  type OpenCommitment,
} from '../../services/superhuman/commitment-follow-up.js';
import { shownRows, singleWriterFor } from '../../services/superhuman/commitment-single-writer.js';
import { commitmentsShown } from '../../services/superhuman/commitment-forget.js';
import { proactiveUserIds } from '../../services/outreach/proactive-channels/proactive-tick.js';
import {
  evaluateProactiveDispatchIfEnabled,
  isProactiveDispatchGateEnabled,
  type ProactiveDispatchRequest,
} from '../../intelligence/prediction/index.js';
import { storedTextForOwner } from '../../tools/domains/proactive/outreach/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'CommitmentPush' });

/** Newest active commitments scanned per run (status + createdAt has a collection-group index). */
const SCAN_LIMIT = 300;

export interface DueCommitment {
  userId: string;
  commitment: OpenCommitment;
}

/** One due commitment per caller, oldest follow-up first. */
export function pickDuePerUser(rows: DueCommitment[], now: number): DueCommitment[] {
  const byUser = new Map<string, DueCommitment>();
  for (const row of rows) {
    if (!dueForPush(row.commitment, now)) continue;
    const held = byUser.get(row.userId);
    if (!held || row.commitment.followUpAfter < held.commitment.followUpAfter) {
      byUser.set(row.userId, row);
    }
  }
  return [...byUser.values()];
}

/** The push text: what they said they'd do, and a question a friend would ask. */
export function pushMessage(c: OpenCommitment): string {
  return `Last time you said ${youSaidYoud(c)}. How did it go?`;
}

async function scanDue(now: number): Promise<DueCommitment[]> {
  const db = getFirestoreDb();
  if (!db) return [];
  const snap = await db
    .collectionGroup('commitments')
    .where('status', '==', 'active')
    .orderBy('createdAt', 'desc')
    .limit(SCAN_LIMIT)
    .get();
  // Each person's forget requests (commitment-forget.ts), read once per person in the scan.
  const users = [...new Set(snap.docs.map((d) => d.ref.parent.parent?.id ?? ''))];
  // COMMITMENT_SINGLE_WRITER is per person here: this server sends for everyone.
  const flags = await Promise.all(
    users.map(async (u) => {
      const on = await singleWriterFor(u);
      const [notForgotten, judged] = await Promise.all([commitmentsShown(u), shownRows(u, on)]);
      return [
        u,
        { on, shown: (d: Record<string, unknown>) => notForgotten(d) && judged(d) },
      ] as const;
    })
  );
  const byUser = new Map(flags);
  const rows: DueCommitment[] = [];
  for (const doc of snap.docs) {
    const userId = doc.ref.parent.parent?.id;
    const flag = userId ? byUser.get(userId) : undefined;
    if (!userId || !flag?.shown(doc.data())) continue;
    const commitment = toOpenCommitment(doc.id, doc.data(), { judgedOnly: flag.on });
    // A money or credential item is raised only on a call, never in a push.
    if (commitment && !commitment.sensitive) rows.push({ userId, commitment });
  }
  return pickDuePerUser(rows, now);
}

export interface PushDeps {
  scan?: (now: number) => Promise<DueCommitment[]>;
  send: (userId: string, message: string, commitmentId: string) => Promise<boolean>;
  store?: CommitmentStore;
  env?: Record<string, string | undefined>;
  gateContext?: (
    userId: string,
    commitment: OpenCommitment
  ) => Promise<Partial<ProactiveDispatchRequest>> | Partial<ProactiveDispatchRequest>;
}

/** Push one follow-up per caller whose commitment is due. Returns how many were sent. */
export async function sendCommitmentPushes(
  deps: PushDeps,
  now: number = Date.now()
): Promise<number> {
  const store = deps.store ?? firestoreCommitmentStore;
  // A failed scan must not take the rest of the outreach job down with it.
  const due = await (deps.scan ?? scanDue)(now).catch((error: unknown) => {
    log.warn({ error: String(error) }, 'Commitment scan failed');
    return [];
  });
  // Proactive check-ins (PROACTIVE_CHANNELS) ask these users themselves.
  const proactive = new Set(due.length > 0 ? await proactiveUserIds() : []);
  const gateEnabled = isProactiveDispatchGateEnabled(deps.env);
  let sent = 0;
  for (const { userId, commitment } of due) {
    if (proactive.has(userId)) continue;
    // Inside the try: one person's row that can't be read or screened skips only them.
    try {
      if (gateEnabled) {
        const extra = deps.gateContext ? await deps.gateContext(userId, commitment) : undefined;
        const decision = evaluateProactiveDispatchIfEnabled(
          {
            channel: 'commitment-push',
            nowIso: new Date(now).toISOString(),
            ...extra,
          },
          deps.env
        );
        if (decision && decision.decision !== 'allow') {
          log.info(
            { userId: userId.slice(0, 8), decision: decision.decision, reason: decision.reason },
            'Commitment push gated'
          );
          continue;
        }
      }
      const message = pushMessage(commitment);
      if (!storedTextForOwner([message], { site: 'commitment-push', userId })) continue;
      if (!(await deps.send(userId, message, commitment.id))) continue;
      sent++;
      await store.markFollowedUp(userId, commitment, now);
    } catch (error) {
      log.warn(
        { error: String(error), userId, commitmentId: commitment.id },
        'Commitment push failed'
      );
    }
  }
  log.info({ due: due.length, sent }, 'Commitment pushes done');
  return sent;
}
