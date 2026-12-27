/**
 * Firestore-backed Decision Journal store (L1 persistence adapter).
 *
 * Persists major life & leadership decisions under `bogle_users/{uid}/decision_journal`
 * with automatic 30/90-day post-mortem review dates.
 *
 * @module services/stores/decision-journal-store
 */

import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

const SAFE_DECISION_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/;

interface StoredDecisionJournalEntry {
  readonly id: string;
  readonly decision: string;
  readonly category: string;
  readonly rationale: string | null;
  readonly expectedOutcome: string | null;
  readonly confidence: number | null;
  readonly status: 'active' | 'reviewed';
  readonly createdAt: string;
  readonly reviewAt: string;
  readonly outcome: 'good' | 'bad' | 'mixed' | 'unclear' | null;
  readonly lessonsLearned?: string;
  readonly reviewedAt?: string;
}

export const firestoreDecisionJournalPort = {
  async save(userId: string, entry: StoredDecisionJournalEntry): Promise<boolean> {
    const db = getFirestoreDb();
    if (!db || !userId || !SAFE_DECISION_ID_RE.test(entry.id)) return false;
    await db
      .collection('bogle_users')
      .doc(userId)
      .collection('decision_journal')
      .doc(entry.id)
      .set(cleanForFirestore(entry));
    return true;
  },
  async recordOutcome(
    userId: string,
    decisionId: string,
    patch: { outcome?: 'good' | 'bad' | 'mixed' | 'unclear'; lessonsLearned?: string }
  ): Promise<boolean> {
    const db = getFirestoreDb();
    if (!db || !userId || !SAFE_DECISION_ID_RE.test(decisionId)) return false;
    const ref = db
      .collection('bogle_users')
      .doc(userId)
      .collection('decision_journal')
      .doc(decisionId);
    const existing = await ref.get();
    if (!existing.exists) return false;
    await ref.update(
      cleanForFirestore({
        ...(patch.outcome ? { outcome: patch.outcome, status: 'reviewed' } : {}),
        ...(patch.lessonsLearned ? { lessonsLearned: patch.lessonsLearned.trim() } : {}),
        reviewedAt: new Date().toISOString(),
      })
    );
    return true;
  },
  async list(userId: string, limit = 8): Promise<StoredDecisionJournalEntry[]> {
    const db = getFirestoreDb();
    if (!db || !userId) return [];
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('decision_journal')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get()
      .catch(() => null);
    if (!snap) return [];
    return snap.docs.map((d) => d.data() as StoredDecisionJournalEntry);
  },
};
