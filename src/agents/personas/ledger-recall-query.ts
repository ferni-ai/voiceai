/**
 * Life ledger recall from Firestore: one persona's facts, newest first.
 *
 * The persona is filtered in the query itself. Reading the newest `limit * 3` facts of every
 * persona and filtering afterwards let other personas' facts, and retracted ones, crowd a
 * persona's older facts out of recall entirely.
 *
 * Retracted and superseded facts can't be filtered in the query: a live fact carries neither
 * field, and Firestore's `==` and `!=` skip any document that lacks the field. So pages are
 * read until `limit` live facts are kept, the persona has no more facts, or MAX_PAGES pages
 * have been read.
 *
 * LEDGER_RECALL_BY_PERSONA turns it on (off by default: off is the old read, as before). The
 * query needs the composite index persona_told (personaId ASC, saidAt DESC), so create it in
 * dev and prod before turning the flag on. If the flag is on while the index is not live,
 * Firestore refuses the query with FAILED_PRECONDITION, and recall falls back to the old read
 * with a warning, so it is never worse than before.
 */
import type { CollectionReference, Query } from '@google-cloud/firestore';
import type { LedgerFact } from './life-ledger.js';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'LedgerRecallQuery' });

type StoredFact = LedgerFact & { retracted?: boolean };

/** Bounds the reads when a persona's newest facts are mostly retracted or superseded. */
const MAX_PAGES = 4;
/** gRPC status for a query whose composite index does not exist (yet). */
const FAILED_PRECONDITION = 9;

const live = (f: StoredFact): boolean => f.retracted !== true && !f.supersededAt;

/** The old read: the newest `page` facts of every persona, then this persona's live ones. */
async function newestOfEveryPersona(
  told: CollectionReference,
  personaId: string,
  page: number,
  limit: number
): Promise<LedgerFact[]> {
  const snap = await told.orderBy('saidAt', 'desc').limit(page).get();
  return snap.docs
    .map((d) => d.data() as StoredFact)
    .filter((f) => f.personaId === personaId && live(f))
    .slice(0, limit);
}

async function livePages(
  query: Query,
  page: number,
  limit: number,
  pagesLeft: number
): Promise<LedgerFact[]> {
  const snap = await query.limit(page).get();
  const kept = snap.docs.map((d) => d.data() as StoredFact).filter(live);
  if (kept.length >= limit || snap.docs.length < page || pagesLeft <= 1)
    return kept.slice(0, limit);
  const rest = await livePages(
    query.startAfter(snap.docs[snap.docs.length - 1]),
    page,
    limit - kept.length,
    pagesLeft - 1
  );
  return [...kept, ...rest];
}

/** What `personaId` has told this user, newest first: at most `limit` live facts. */
export async function recentLedgerFacts(
  userId: string,
  personaId: string,
  limit: number
): Promise<LedgerFact[]> {
  const { getFirestoreDb } = await import('../../utils/firestore-utils.js');
  const db = getFirestoreDb();
  if (!db) return [];
  const told = db.collection('bogle_users').doc(userId).collection('persona_told');
  const page = limit * 3;
  if (!flagOn('LEDGER_RECALL_BY_PERSONA'))
    return newestOfEveryPersona(told, personaId, page, limit);
  try {
    return await livePages(
      told.where('personaId', '==', personaId).orderBy('saidAt', 'desc'),
      page,
      limit,
      MAX_PAGES
    );
  } catch (error: unknown) {
    if ((error as { code?: unknown }).code !== FAILED_PRECONDITION) throw error;
    log.warn(
      { personaId },
      'Ledger recall index not live yet; reading the newest facts of every persona'
    );
    return newestOfEveryPersona(told, personaId, page, limit);
  }
}
