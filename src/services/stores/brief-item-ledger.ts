/**
 * Per-item surfacing ledger for Alex's morning brief:
 * bogle_users/{uid}/brief_item_ledger/{store}:{refHash}.
 *
 * Tracks how many times each open task or commitment has been surfaced in a sent
 * morning brief and enforces exponential backoff + a hard 3-mention cap:
 * - Mention 1: eligible immediately.
 * - Mention 2: eligible only after 48 hours since Mention 1.
 * - Mention 3 (final check): eligible only after 96 hours since Mention 2
 *   (tagged `finalCheck: true` so compose.ts asks "Still on your list, or reply 'drop'?").
 * - After Mention 3 with no user update (same version): auto-retired (`max-mentions`).
 *
 * Zero PII: stores only the store kind, SHA-256 ref hash, counts, and timestamps —
 * never task titles, commitment text, or raw user words.
 *
 * @module services/stores/brief-item-ledger
 */

import { createHash } from 'crypto';
import type { CollectionReference, Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BriefItemLedger' });

const BRIEF_ITEM_LEDGER_COLLECTION = 'brief_item_ledger';
const MAX_BRIEF_MENTIONS = 3;
const HOUR_MS = 60 * 60 * 1000;
const MENTION_2_BACKOFF_MS = 48 * HOUR_MS;
const MENTION_3_BACKOFF_MS = 96 * HOUR_MS;

type BriefLedgerStoreKind = 'tasks' | 'commitments';

interface BriefLedgerRef {
  readonly store: BriefLedgerStoreKind;
  readonly ref: string;
  readonly version?: string;
}

interface BriefLedgerEntry {
  readonly store: BriefLedgerStoreKind;
  readonly refHash: string;
  readonly surfacedCount: number;
  readonly lastSurfacedAt: string;
  readonly version: string;
  readonly retiredAt?: string;
}

export type CadenceDropReason = 'backoff' | 'max-mentions';

type CadenceDecision =
  | {
      readonly eligible: true;
      readonly mentionNumber: 1 | 2 | 3;
      readonly finalCheck: boolean;
      readonly previouslySurfaced: boolean;
    }
  | {
      readonly eligible: false;
      readonly dropReason: CadenceDropReason;
      readonly needsRetireStamp: boolean;
    };

export interface BriefItemLedgerStore {
  /** Reads stored ledger entries for `refs`, keyed by `briefLedgerDocId(ref)`. */
  getMany: (
    userId: string,
    refs: readonly BriefLedgerRef[]
  ) => Promise<ReadonlyMap<string, BriefLedgerEntry>>;
  /** Records that `refs` were surfaced in a sent morning brief at `now`. */
  recordSurfaced: (userId: string, refs: readonly BriefLedgerRef[], now: Date) => Promise<void>;
  /** Stamps `retiredAt` on items auto-retired after MAX_BRIEF_MENTIONS. */
  markRetired: (userId: string, refs: readonly BriefLedgerRef[], now: Date) => Promise<void>;
}

const ISO_OR_NUM =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$|^\d+$/;

function hashHex(input: string, len: number): string {
  return createHash('sha256').update(input).digest('hex').slice(0, len);
}

/** Opaque, Firestore-safe document ID: `{store}:{sha256(store:ref).slice(0, 24)}`. */
function briefLedgerDocId(ref: Pick<BriefLedgerRef, 'store' | 'ref'>): string {
  return `${ref.store}:${hashHex(`${ref.store}:${ref.ref}`, 24)}`;
}

/** Keeps empty or timestamp-shaped versions verbatim; hashes any other string to guarantee zero PII. */
function normalizeLedgerVersion(version: string | undefined): string {
  if (!version) return '';
  return ISO_OR_NUM.test(version) ? version : `h:${hashHex(version, 16)}`;
}

/** Pure cadence decision for one open brief item against its stored ledger entry. */
function evaluateBriefItemCadence(
  ref: BriefLedgerRef,
  entry: BriefLedgerEntry | undefined,
  now: Date
): CadenceDecision {
  const version = normalizeLedgerVersion(ref.version);
  if (!entry || entry.version !== version) {
    return { eligible: true, mentionNumber: 1, finalCheck: false, previouslySurfaced: false };
  }
  if (entry.retiredAt !== undefined || entry.surfacedCount >= MAX_BRIEF_MENTIONS) {
    return {
      eligible: false,
      dropReason: 'max-mentions',
      needsRetireStamp: entry.retiredAt === undefined,
    };
  }
  const lastMs = Date.parse(entry.lastSurfacedAt);
  const elapsedMs = Number.isFinite(lastMs) ? now.getTime() - lastMs : Infinity;
  if (entry.surfacedCount === 1) {
    if (elapsedMs < MENTION_2_BACKOFF_MS) {
      return { eligible: false, dropReason: 'backoff', needsRetireStamp: false };
    }
    return { eligible: true, mentionNumber: 2, finalCheck: false, previouslySurfaced: true };
  }
  if (elapsedMs < MENTION_3_BACKOFF_MS) {
    return { eligible: false, dropReason: 'backoff', needsRetireStamp: false };
  }
  return { eligible: true, mentionNumber: 3, finalCheck: true, previouslySurfaced: true };
}

function parseEntry(data: unknown): BriefLedgerEntry | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const { store } = d;
  if (store !== 'tasks' && store !== 'commitments') return null;
  if (
    typeof d.refHash !== 'string' ||
    typeof d.surfacedCount !== 'number' ||
    !Number.isFinite(d.surfacedCount) ||
    typeof d.lastSurfacedAt !== 'string' ||
    typeof d.version !== 'string'
  ) {
    return null;
  }
  return {
    store,
    refHash: d.refHash,
    surfacedCount: d.surfacedCount,
    lastSurfacedAt: d.lastSurfacedAt,
    version: d.version,
    ...(typeof d.retiredAt === 'string' ? { retiredAt: d.retiredAt } : {}),
  };
}

function createBriefItemLedgerStore(db: Firestore): BriefItemLedgerStore {
  const mine = (userId: string): CollectionReference =>
    db.collection('bogle_users').doc(userId).collection(BRIEF_ITEM_LEDGER_COLLECTION);

  return {
    async getMany(userId, refs) {
      const uniqueIds = [...new Set(refs.map((r) => briefLedgerDocId(r)))];
      const out = new Map<string, BriefLedgerEntry>();
      if (uniqueIds.length === 0) return out;
      const snaps = await Promise.all(uniqueIds.map(async (id) => mine(userId).doc(id).get()));
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const entry = parseEntry(snap.data());
        if (entry) out.set(snap.id, entry);
      }
      return out;
    },

    async recordSurfaced(userId, refs, now) {
      if (refs.length === 0) return;
      const nowIso = now.toISOString();
      const byId = new Map(refs.map((r) => [briefLedgerDocId(r), r]));
      const existing = await this.getMany(userId, [...byId.values()]);
      await Promise.all(
        [...byId.entries()].map(async ([docId, ref]) => {
          const prev = existing.get(docId);
          const version = normalizeLedgerVersion(ref.version);
          const sameVersion = prev !== undefined && prev.version === version;
          const surfacedCount = sameVersion ? prev.surfacedCount + 1 : 1;
          const payload: BriefLedgerEntry = {
            store: ref.store,
            refHash: docId.slice(ref.store.length + 1),
            surfacedCount,
            lastSurfacedAt: nowIso,
            version,
          };
          await safeSet(mine(userId).doc(docId), payload);
        })
      );
    },

    async markRetired(userId, refs, now) {
      if (refs.length === 0) return;
      const nowIso = now.toISOString();
      const uniqueIds = [...new Set(refs.map((r) => briefLedgerDocId(r)))];
      await Promise.all(
        uniqueIds.map(async (docId) =>
          safeSet(mine(userId).doc(docId), { retiredAt: nowIso }, { merge: true })
        )
      );
    },
  };
}

export function firestoreBriefItemLedgerStore(
  db: Firestore | null = getFirestoreDb()
): BriefItemLedgerStore | null {
  return db ? createBriefItemLedgerStore(db) : null;
}

interface CadenceRefs {
  readonly reminders: readonly unknown[];
  readonly tasks: ReadonlyArray<{ store: string; ref: string; version?: string } | undefined>;
  readonly commitments: ReadonlyArray<{ store: string; ref: string; version?: string } | undefined>;
}

interface CadenceResult<T> {
  readonly day: T;
  readonly dropped: Partial<Record<CadenceDropReason, number>>;
  readonly surfacedRefs: readonly BriefLedgerRef[];
  readonly retireRefs: readonly BriefLedgerRef[];
  readonly hasFinalCheck: boolean;
}

const LEDGER_LISTS = ['tasks', 'commitments'] as const;

function asLedgerRef(
  ref: { store: string; ref: string; version?: string } | undefined
): BriefLedgerRef | null {
  if (!ref || (ref.store !== 'tasks' && ref.store !== 'commitments')) return null;
  return { store: ref.store, ref: ref.ref, ...(ref.version ? { version: ref.version } : {}) };
}

/** Filters `tasks` and `commitments` in `day` through the per-item backoff & max-mentions cap. */
export async function applyBriefItemCadence<
  T extends {
    readonly tasks: readonly string[];
    readonly commitments: readonly string[];
    readonly refs?: CadenceRefs;
  },
>(userId: string, day: T, ledger: BriefItemLedgerStore, now: Date): Promise<CadenceResult<T>> {
  const { refs } = day;
  if (!refs) {
    return { day, dropped: {}, surfacedRefs: [], retireRefs: [], hasFinalCheck: false };
  }
  const allRefs = LEDGER_LISTS.flatMap((list) =>
    refs[list].map(asLedgerRef).filter((r): r is BriefLedgerRef => r !== null)
  );
  if (allRefs.length === 0) {
    return { day, dropped: {}, surfacedRefs: [], retireRefs: [], hasFinalCheck: false };
  }
  let entries: ReadonlyMap<string, BriefLedgerEntry>;
  try {
    entries = await ledger.getMany(userId, allRefs);
  } catch (error) {
    log.warn({ count: allRefs.length, error: String(error) }, 'BRIEF_ITEM_LEDGER_READ_FAILED');
    return { day, dropped: {}, surfacedRefs: allRefs, retireRefs: [], hasFinalCheck: false };
  }
  const dropped: Partial<Record<CadenceDropReason, number>> = {};
  const surfacedRefs: BriefLedgerRef[] = [];
  const retireRefs: BriefLedgerRef[] = [];
  let hasFinalCheck = false;
  const out = { ...day, refs: { ...refs } };

  for (const list of LEDGER_LISTS) {
    const keptTexts: string[] = [];
    const keptRefs: Array<{ store: string; ref: string; version?: string } | undefined> = [];
    day[list].forEach((text, i) => {
      const rawRef = refs[list][i];
      const ledgerRef = asLedgerRef(rawRef);
      if (!ledgerRef) {
        keptTexts.push(text);
        keptRefs.push(rawRef);
        return;
      }
      const decision = evaluateBriefItemCadence(
        ledgerRef,
        entries.get(briefLedgerDocId(ledgerRef)),
        now
      );
      if (!decision.eligible) {
        dropped[decision.dropReason] = (dropped[decision.dropReason] ?? 0) + 1;
        if (decision.needsRetireStamp) retireRefs.push(ledgerRef);
        return;
      }
      keptTexts.push(text);
      keptRefs.push(rawRef);
      surfacedRefs.push(ledgerRef);
      if (decision.finalCheck) hasFinalCheck = true;
    });
    Object.assign(out, { [list]: keptTexts });
    out.refs = { ...out.refs, [list]: keptRefs };
  }

  return { day: out, dropped, surfacedRefs, retireRefs, hasFinalCheck };
}
