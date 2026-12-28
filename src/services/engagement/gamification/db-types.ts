/**
 * Gamification Store Internal Structural Context & Path Helpers
 *
 * Defines minimal structural Firestore interfaces and shared path builders so
 * subcollection operation modules remain free of direct vendor SDK and L1
 * utility imports.
 *
 * @module services/engagement/gamification/db-types
 */

import type { GamificationProfile } from './schemas.js';

export const USERS_COLLECTION = 'users';
export const GAMIFICATION_SUBCOLLECTION = 'maya_gamification';
const LEADERBOARD_COLLECTION = 'maya_leaderboards';

/** Firestore batch write limit */
export const FIRESTORE_BATCH_LIMIT = 500;

export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

interface DocSnapshotLike {
  readonly exists: boolean;
  readonly ref: DocRefLike;
  data: () => unknown;
}

interface QuerySnapshotLike {
  readonly docs: readonly DocSnapshotLike[];
}

interface CountSnapshotLike {
  data: () => { count: number };
}

interface QueryLike {
  where: (field: string, op: '==' | '>=' | '<=' | '>', value: unknown) => QueryLike;
  orderBy: (field: string, direction?: 'asc' | 'desc') => QueryLike;
  limit: (n: number) => QueryLike;
  count: () => { get: () => Promise<CountSnapshotLike> };
  get: () => Promise<QuerySnapshotLike>;
}

interface DocRefLike {
  get: () => Promise<DocSnapshotLike>;
  set: (data: Record<string, unknown>) => Promise<unknown>;
  delete: () => Promise<unknown>;
  collection: (path: string) => CollectionRefLike;
}

export interface CollectionRefLike extends QueryLike {
  doc: (id: string) => DocRefLike;
}

interface WriteBatchLike {
  delete: (ref: DocRefLike) => WriteBatchLike;
  commit: () => Promise<unknown>;
}

export interface FirestoreLike {
  collection: (path: string) => CollectionRefLike;
  batch: () => WriteBatchLike;
}

export interface GamificationStoreContext {
  ensureDb: () => Promise<FirestoreLike | null>;
  getDb: () => FirestoreLike | null;
  cleanForFirestore: <T>(data: T) => Record<string, unknown>;
  removeUndefined: <T extends object>(data: T) => Record<string, unknown>;
  getProfile: (userId: string) => Promise<GamificationProfile>;
  updateProfile: (
    userId: string,
    updates: Partial<GamificationProfile>
  ) => Promise<GamificationProfile>;
  addXP: (
    userId: string,
    amount: number,
    reason: string
  ) => Promise<{ newTotal: number; leveledUp: boolean; newLevel: number }>;
  clearProfileCache: (userId: string) => void;
}

export function userGamificationCollection(db: FirestoreLike, userId: string): CollectionRefLike {
  return db.collection(USERS_COLLECTION).doc(userId).collection(GAMIFICATION_SUBCOLLECTION);
}

export function userSubcollectionItems(
  db: FirestoreLike,
  userId: string,
  subcol: 'badges' | 'challenges' | 'behavior_tools' | 'mood_logs'
): CollectionRefLike {
  return userGamificationCollection(db, userId).doc(subcol).collection('items');
}

export function leaderboardEntriesCollection(
  db: FirestoreLike,
  period: LeaderboardPeriod
): CollectionRefLike {
  return db.collection(LEADERBOARD_COLLECTION).doc(period).collection('entries');
}
