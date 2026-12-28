/**
 * Profile-derived memory suppression helpers for GET/DELETE /api/cognitive/memories.
 *
 * @module api/routes/profile-memory-suppression
 */
import { FieldValue } from '@google-cloud/firestore';
import { forgetTokens } from '../../memory/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import type { AnyRecord, Pattern } from './types.js';

export const PROFILE_MEMORY_ID = /^[\w:.-]{1,200}$/;

export async function getSuppressedProfileMemoryIds(userId: string): Promise<Set<string>> {
  const db = getFirestoreDb();
  if (!db) return new Set();
  try {
    const doc = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('memory_state')
      .doc('suppressed_memories')
      .get();
    const raw = doc.exists ? doc.data()?.ids : undefined;
    return Array.isArray(raw)
      ? new Set(raw.filter((x): x is string => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

async function recordProfileMemorySuppression(
  userId: string,
  memoryId: string,
  text: string
): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  const nowIso = new Date().toISOString();
  const stateCol = db.collection('bogle_users').doc(userId).collection('memory_state');
  await stateCol.doc('suppressed_memories').set(
    {
      ids: FieldValue.arrayUnion(memoryId),
      updatedAt: nowIso,
    },
    { merge: true }
  );

  const tokens = forgetTokens(text).filter((w) => w.length >= 3);
  const topic = tokens.length >= 2 ? [...new Set(tokens)].join(' ') : null;
  const forgottenRef = stateCol.doc('forgotten');
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(forgottenRef);
    const data = snap.exists ? (snap.data() ?? {}) : {};
    const existingTopics = Array.isArray(data.topics)
      ? data.topics.filter((t): t is string => typeof t === 'string')
      : [];
    const nextTopics =
      topic && !existingTopics.includes(topic) ? [...existingTopics, topic] : existingTopics;
    const prevGen = typeof data.generation === 'number' ? data.generation : 0;
    tx.set(
      forgottenRef,
      { ...data, topics: nextTopics, generation: prevGen + 1, updatedAt: nowIso },
      { merge: true }
    );
  });
}

export async function trySuppressProfileMemory(
  userId: string,
  memoryId: string,
  loadProfile: (uid: string) => Promise<unknown>,
  extractLearned: (profile: unknown) => Promise<{
    memories: Array<{ id: string; content: string }>;
    patterns: Array<{ id: string; pattern: string }>;
  }>,
  extractPatterns: (profile: AnyRecord | null) => Pattern[]
): Promise<boolean> {
  const rawProfile: unknown = await loadProfile(userId);
  const userProfile =
    rawProfile && typeof rawProfile === 'object' ? (rawProfile as AnyRecord) : null;
  if (!userProfile) return false;

  const profileData = await extractLearned(userProfile);
  const profileMem = (profileData.memories || []).find((m) => m.id === memoryId);
  const profilePat = [...extractPatterns(userProfile), ...(profileData.patterns || [])].find(
    (p) => p.id === memoryId
  );
  const matchedText = profileMem?.content ?? profilePat?.pattern;
  if (matchedText === undefined) return false;

  await recordProfileMemorySuppression(userId, memoryId, matchedText);
  return true;
}
