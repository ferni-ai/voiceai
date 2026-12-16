/**
 * Firestore-backed Decision Journal store (L1 persistence adapter).
 *
 * Persists major life & leadership decisions under `bogle_users/{uid}/decision_journal`
 * with automatic 30/90-day post-mortem review dates.
 *
 * @module services/stores/decision-journal-store
 */

import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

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
    if (!db || !userId) return false;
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
    if (!db || !userId || !decisionId) return false;
    await db
      .collection('bogle_users')
      .doc(userId)
      .collection('decision_journal')
      .doc(decisionId)
      .set(
        cleanForFirestore({
          ...(patch.outcome ? { outcome: patch.outcome, status: 'reviewed' } : {}),
          ...(patch.lessonsLearned ? { lessonsLearned: patch.lessonsLearned.trim() } : {}),
          reviewedAt: new Date().toISOString(),
        }),
        { merge: true }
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
