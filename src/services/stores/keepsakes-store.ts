/**
 * L1 Firestore store for Keepsake Artifacts:
 * - `bogle_users/{uid}/keepsake_cards/{sessionId}` ("What shifted today")
 * - `bogle_users/{uid}/becoming_letters/{monthKey}` ("Who you are becoming")
 *
 * @module services/stores/keepsakes-store
 */

import type { MonthlyBecomingLetter, WhatShiftedCard } from '../coaching/index.js';
import type { QueryDocumentSnapshot } from '@google-cloud/firestore';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

export interface KeepsakesStore {
  saveCard: (userId: string, card: WhatShiftedCard) => Promise<void>;
  listCards: (userId: string, limit?: number) => Promise<WhatShiftedCard[]>;
  saveLetter: (letter: MonthlyBecomingLetter) => Promise<void>;
  listLetters: (userId: string, limit?: number) => Promise<MonthlyBecomingLetter[]>;
}

function monthKey(monthLabel: string): string {
  return (
    monthLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'month'
  );
}

/** A stored card row, with defaults for missing or mistyped fields. */
function cardFromDoc(doc: QueryDocumentSnapshot): WhatShiftedCard {
  const d = doc.data();
  return {
    sessionId: typeof d.sessionId === 'string' ? d.sessionId : doc.id,
    dateIso: typeof d.dateIso === 'string' ? d.dateIso : '',
    title: typeof d.title === 'string' ? d.title : 'What shifted today',
    whatWeNamed: typeof d.whatWeNamed === 'string' ? d.whatWeNamed : '',
    whatShifted: typeof d.whatShifted === 'string' ? d.whatShifted : '',
    oneTinyStep: typeof d.oneTinyStep === 'string' ? d.oneTinyStep : null,
  };
}

/** A stored letter row, with defaults for missing or mistyped fields. */
function letterFromDoc(doc: QueryDocumentSnapshot, userId: string): MonthlyBecomingLetter {
  const d = doc.data();
  return {
    userId: typeof d.userId === 'string' ? d.userId : userId,
    monthLabel: typeof d.monthLabel === 'string' ? d.monthLabel : doc.id,
    title: typeof d.title === 'string' ? d.title : 'Who you are becoming',
    paragraphs: Array.isArray(d.paragraphs)
      ? d.paragraphs.filter((p: unknown): p is string => typeof p === 'string')
      : [],
    evidenceCount: typeof d.evidenceCount === 'number' ? d.evidenceCount : 0,
  };
}

export function firestoreKeepsakesStore(): KeepsakesStore | null {
  const db = getFirestoreDb();
  if (!db) return null;

  return {
    async saveCard(userId, card) {
      await db
        .collection('bogle_users')
        .doc(userId)
        .collection('keepsake_cards')
        .doc(card.sessionId)
        .set(
          cleanForFirestore({
            sessionId: card.sessionId,
            dateIso: card.dateIso,
            title: card.title,
            whatWeNamed: card.whatWeNamed,
            whatShifted: card.whatShifted,
            oneTinyStep: card.oneTinyStep,
          }),
          { merge: true }
        );
    },

    async listCards(userId, limit = 12) {
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('keepsake_cards')
        .orderBy('dateIso', 'desc')
        .limit(limit)
        .get();
      return snap.docs.map(cardFromDoc);
    },

    async saveLetter(letter) {
      await db
        .collection('bogle_users')
        .doc(letter.userId)
        .collection('becoming_letters')
        .doc(monthKey(letter.monthLabel))
        .set(
          cleanForFirestore({
            userId: letter.userId,
            monthLabel: letter.monthLabel,
            title: letter.title,
            paragraphs: [...letter.paragraphs],
            evidenceCount: letter.evidenceCount,
            savedAt: new Date().toISOString(),
          }),
          { merge: true }
        );
    },

    async listLetters(userId, limit = 6) {
      const snap = await db
        .collection('bogle_users')
        .doc(userId)
        .collection('becoming_letters')
        .orderBy('savedAt', 'desc')
        .limit(limit)
        .get();
      return snap.docs.map((doc) => letterFromDoc(doc, userId));
    },
  };
}
