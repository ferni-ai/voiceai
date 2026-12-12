/**
 * Firestore store for owner reports: bogle_users/{uid}/owner_reports/{key}.
 *
 * Implements the owner-reports context's OwnerReportStore port
 * (services/owner-reports/ports.ts). claim() uses create(), which fails when
 * the document is already there, so the same finished run is told once even
 * when two workers report it. Reads drop documents that don't look like a
 * report (logged) rather than hand half a record to the daily note.
 *
 * @module services/stores/owner-report-store
 */

import type { CollectionReference, Firestore } from '@google-cloud/firestore';
import {
  REPORT_SOURCES,
  type OwnerReportStore,
  type ReportChannel,
  type ReportSource,
  type StoredReport,
} from '../owner-reports/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeUpdate } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'owner-report-store' });

const COLLECTION = 'owner_reports';
const SOURCES: ReadonlySet<string> = new Set(REPORT_SOURCES);
const CHANNELS: ReadonlySet<string> = new Set(['text', 'push', 'app']);

/** Firestore's ALREADY_EXISTS, from create() on a document that is there. */
function alreadyExists(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS';
}

function reportOf(id: string, data: unknown): StoredReport | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const ok =
    typeof d.userId === 'string' &&
    typeof d.source === 'string' &&
    SOURCES.has(d.source) &&
    typeof d.sourceId === 'string' &&
    typeof d.headline === 'string' &&
    typeof d.at === 'string';
  if (!ok) return null;
  const told =
    typeof d.told === 'string' && CHANNELS.has(d.told) ? (d.told as ReportChannel) : null;
  return {
    key: id,
    userId: d.userId as string,
    source: d.source as ReportSource,
    sourceId: d.sourceId as string,
    headline: d.headline as string,
    needsYou: d.needsYou === true,
    at: d.at as string,
    told,
  };
}

export function createOwnerReportStore(db: Firestore): OwnerReportStore {
  const reports = (userId: string): CollectionReference =>
    db.collection('bogle_users').doc(userId).collection(COLLECTION);
  return {
    claim: async (report, key, now) => {
      const stored: StoredReport = { ...report, key, at: now.toISOString(), told: null };
      try {
        await reports(report.userId).doc(key).create(stored);
        return stored;
      } catch (error) {
        if (alreadyExists(error)) return null;
        throw error;
      }
    },
    markTold: async (userId, key, channel) => {
      await safeUpdate(reports(userId).doc(key), { told: channel });
    },
    between: async (userId, from, to) => {
      const snap = await reports(userId)
        .where('at', '>=', from.toISOString())
        .where('at', '<', to.toISOString())
        .orderBy('at')
        .get();
      const out: StoredReport[] = [];
      for (const doc of snap.docs) {
        const r = reportOf(doc.id, doc.data());
        if (r) out.push(r);
        else log.warn({ key: doc.id }, 'Owner report dropped: not a report');
      }
      return out;
    },
  };
}

export function firestoreOwnerReportStore(): OwnerReportStore | null {
  const db = getFirestoreDb();
  return db ? createOwnerReportStore(db) : null;
}
