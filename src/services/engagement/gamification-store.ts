/**
 * Maya Gamification Store
 *
 * Dedicated Firestore-backed storage for Maya's gamification system.
 * Uses subcollections for better querying and scalability:
 *
 * users/{userId}/
 *   maya_gamification/
 *     profile (single doc)
 *     badges/{badgeId}
 *     challenges/{challengeId}
 *     achievements/{achievementId}
 *     mood_logs/{logId}
 *     behavior_tools/{toolId}
 *
 * maya_leaderboards/
 *   global/
 *     weekly_xp
 *     monthly_xp
 *     all_time_xp
 *   by_domain/{domainId}
 *
 * Schemas and subcollection/leaderboard/portability operations live in sibling
 * `gamification/*.ts` modules; this module owns the Firestore lifecycle,
 * profile cache, and public `MayaGamificationStore` facade.
 */

import {
  type CollectionReference,
  type DocumentReference,
  Firestore,
  type Query,
} from '@google-cloud/firestore';
import { cleanForFirestore, removeUndefined } from '../../utils/document-sanitize.js';
import { getLogger } from '../../utils/safe-logger.js';
import {
  awardBadgeOp,
  getActiveChallengesOp,
  getBadgesByRarityOp,
  getCompletedChallengesOp,
  getUserBadgesOp,
  hasBadgeOp,
  startChallengeOp,
  updateChallengeOp,
} from './gamification/badge-and-challenge-ops.js';
import {
  deleteUserDataOp,
  exportUserDataOp,
  importUserDataOp,
} from './gamification/data-portability-ops.js';
import {
  type CollectionRefLike,
  type FirestoreLike,
  GAMIFICATION_SUBCOLLECTION,
  type GamificationStoreContext,
  type LeaderboardPeriod,
  USERS_COLLECTION,
} from './gamification/db-types.js';
import {
  getLeaderboardOp,
  getUserRankOp,
  setLeaderboardPreferencesOp,
  updateLeaderboardEntryOp,
} from './gamification/leaderboard-ops.js';
import {
  type BehaviorToolUsage,
  calculateLevel,
  type ChallengeProgress,
  createDefaultProfile,
  type EarnedBadge,
  type GamificationExport,
  type GamificationProfile,
  GamificationProfileSchema,
  type LeaderboardEntry,
  type MoodLog,
} from './gamification/schemas.js';
import {
  getBehaviorToolsByTypeOp,
  getMoodLogsOp,
  logMoodOp,
  saveBehaviorToolOp,
} from './gamification/tool-and-mood-ops.js';

export {
  type BehaviorToolUsage,
  BehaviorToolUsageSchema,
  type ChallengeProgress,
  ChallengeProgressSchema,
  type EarnedBadge,
  EarnedBadgeSchema,
  type GamificationExport,
  GamificationExportSchema,
  type GamificationProfile,
  GamificationProfileSchema,
  type LeaderboardEntry,
  LeaderboardEntrySchema,
  type MoodLog,
  MoodLogSchema,
} from './gamification/schemas.js';

const rawDocRefs = new WeakMap<object, DocumentReference>();

function wrapDocRef(ref: DocumentReference): ReturnType<CollectionRefLike['doc']> {
  const wrapped: ReturnType<CollectionRefLike['doc']> = {
    get: async () => {
      const snap = await ref.get();
      return { exists: snap.exists, ref: wrapDocRef(snap.ref), data: () => snap.data() };
    },
    set: async (data) => ref.set(data),
    delete: async () => ref.delete(),
    collection: (path) => wrapCollection(ref.collection(path)),
  };
  rawDocRefs.set(wrapped, ref);
  return wrapped;
}

function wrapQuery(
  q: Query
): Pick<CollectionRefLike, 'where' | 'orderBy' | 'limit' | 'count' | 'get'> {
  return {
    where: (field, op, value) => wrapQuery(q.where(field, op, value)),
    orderBy: (field, direction) => wrapQuery(q.orderBy(field, direction)),
    limit: (n) => wrapQuery(q.limit(n)),
    count: () => ({ get: async () => q.count().get() }),
    get: async () => {
      const snap = await q.get();
      return {
        docs: snap.docs.map((d) => ({
          exists: d.exists,
          ref: wrapDocRef(d.ref),
          data: () => d.data(),
        })),
      };
    },
  };
}

function wrapCollection(col: CollectionReference): CollectionRefLike {
  return {
    ...wrapQuery(col),
    doc: (id) => wrapDocRef(col.doc(id)),
  };
}

function wrapFirestore(db: Firestore): FirestoreLike {
  return {
    collection: (path) => wrapCollection(db.collection(path)),
    batch: () => {
      const batch = db.batch();
      const wrapped = {
        delete: (ref: object) => {
          const raw = rawDocRefs.get(ref);
          if (raw) batch.delete(raw);
          return wrapped;
        },
        commit: async () => batch.commit(),
      };
      return wrapped;
    },
  };
}

class MayaGamificationStore {
  private db: Firestore | null = null;
  private initialized = false;

  // Cache for hot data
  private profileCache = new Map<string, { data: GamificationProfile; expires: number }>();
  private readonly CACHE_TTL = 60 * 1000; // 1 minute cache

  private readonly ctx: GamificationStoreContext = {
    ensureDb: async () => ((await this.ensureInitialized()) ? this.asFirestoreLike() : null),
    getDb: () => this.asFirestoreLike(),
    cleanForFirestore: (data) => cleanForFirestore(data) as Record<string, unknown>,
    removeUndefined: (data) => removeUndefined(data) as Record<string, unknown>,
    getProfile: (userId) => this.getProfile(userId),
    updateProfile: (userId, updates) => this.updateProfile(userId, updates),
    addXP: (userId, amount, reason) => this.addXP(userId, amount, reason),
    clearProfileCache: (userId) => {
      this.profileCache.delete(userId);
    },
  };

  private asFirestoreLike(): FirestoreLike | null {
    return this.db ? wrapFirestore(this.db) : null;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    try {
      this.db = new Firestore({ databaseId: process.env.FIRESTORE_DATABASE || '(default)' });
      this.initialized = true;
      getLogger().info('🎮 Maya Gamification Store initialized');
    } catch (error) {
      getLogger().warn({ error }, 'Firestore not available for gamification store');
      this.db = null;
    }
  }

  private async ensureInitialized(): Promise<boolean> {
    if (!this.initialized) {
      await this.initialize();
    }
    return this.db !== null;
  }

  /** Get or create a user's gamification profile. */
  async getProfile(userId: string): Promise<GamificationProfile> {
    const cached = this.profileCache.get(userId);
    if (cached && cached.expires > Date.now()) {
      return cached.data;
    }

    if (!(await this.ensureInitialized()) || !this.db) {
      return createDefaultProfile(userId, new Date().toISOString());
    }

    try {
      const docRef = this.db
        .collection(USERS_COLLECTION)
        .doc(userId)
        .collection(GAMIFICATION_SUBCOLLECTION)
        .doc('profile');

      const doc = await docRef.get();

      if (doc.exists) {
        const data = doc.data() as GamificationProfile;
        const validated = GamificationProfileSchema.parse(data);
        this.cacheProfile(userId, validated);
        return validated;
      }

      const newProfile = createDefaultProfile(userId, new Date().toISOString());
      await docRef.set(cleanForFirestore(newProfile));
      this.cacheProfile(userId, newProfile);

      getLogger().info({ userId }, '🎮 Created new gamification profile');
      return newProfile;
    } catch (error) {
      getLogger().error({ error, userId }, 'Failed to get gamification profile');
      return createDefaultProfile(userId, new Date().toISOString());
    }
  }

  /** Update a user's gamification profile. */
  async updateProfile(
    userId: string,
    updates: Partial<GamificationProfile>
  ): Promise<GamificationProfile> {
    const profile = await this.getProfile(userId);

    const updatedProfile: GamificationProfile = {
      ...profile,
      ...updates,
      updatedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    };

    const validated = GamificationProfileSchema.parse(updatedProfile);

    if ((await this.ensureInitialized()) && this.db) {
      try {
        await this.db
          .collection(USERS_COLLECTION)
          .doc(userId)
          .collection(GAMIFICATION_SUBCOLLECTION)
          .doc('profile')
          .set(cleanForFirestore(validated));
      } catch (error) {
        getLogger().error({ error, userId }, 'Failed to save gamification profile');
      }
    }

    this.cacheProfile(userId, validated);
    return validated;
  }

  /** Add XP to a user's profile. */
  async addXP(
    userId: string,
    amount: number,
    reason: string
  ): Promise<{ newTotal: number; leveledUp: boolean; newLevel: number }> {
    const profile = await this.getProfile(userId);
    const oldLevel = profile.level;

    const newTotalXP = profile.totalXP + amount;
    const newLevel = calculateLevel(newTotalXP);
    const leveledUp = newLevel > oldLevel;

    await this.updateProfile(userId, {
      totalXP: newTotalXP,
      level: newLevel,
    });

    getLogger().info({ userId, amount, reason, newTotal: newTotalXP, leveledUp }, '⭐ XP added');

    return { newTotal: newTotalXP, leveledUp, newLevel };
  }

  awardBadge(userId: string, badge: Omit<EarnedBadge, 'id' | 'earnedAt'>): Promise<EarnedBadge> {
    return awardBadgeOp(this.ctx, userId, badge);
  }

  getUserBadges(userId: string): Promise<EarnedBadge[]> {
    return getUserBadgesOp(this.ctx, userId);
  }

  getBadgesByRarity(userId: string, rarity: EarnedBadge['rarity']): Promise<EarnedBadge[]> {
    return getBadgesByRarityOp(this.ctx, userId, rarity);
  }

  hasBadge(userId: string, badgeId: string): Promise<boolean> {
    return hasBadgeOp(this.ctx, userId, badgeId);
  }

  startChallenge(
    userId: string,
    challenge: Omit<ChallengeProgress, 'id' | 'startDate' | 'status'>
  ): Promise<ChallengeProgress> {
    return startChallengeOp(this.ctx, userId, challenge);
  }

  updateChallenge(
    userId: string,
    challengeId: string,
    updates: Partial<ChallengeProgress>
  ): Promise<ChallengeProgress | null> {
    return updateChallengeOp(this.ctx, userId, challengeId, updates);
  }

  getActiveChallenges(userId: string): Promise<ChallengeProgress[]> {
    return getActiveChallengesOp(this.ctx, userId);
  }

  getCompletedChallenges(userId: string): Promise<ChallengeProgress[]> {
    return getCompletedChallengesOp(this.ctx, userId);
  }

  saveBehaviorTool(
    userId: string,
    tool: Omit<BehaviorToolUsage, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<BehaviorToolUsage> {
    return saveBehaviorToolOp(this.ctx, userId, tool);
  }

  getBehaviorToolsByType(
    userId: string,
    toolType: BehaviorToolUsage['toolType']
  ): Promise<BehaviorToolUsage[]> {
    return getBehaviorToolsByTypeOp(this.ctx, userId, toolType);
  }

  logMood(userId: string, mood: Omit<MoodLog, 'id'>): Promise<MoodLog> {
    return logMoodOp(this.ctx, userId, mood);
  }

  getMoodLogs(userId: string, startDate: Date, endDate: Date): Promise<MoodLog[]> {
    return getMoodLogsOp(this.ctx, userId, startDate, endDate);
  }

  updateLeaderboardEntry(userId: string): Promise<void> {
    return updateLeaderboardEntryOp(this.ctx, userId);
  }

  getLeaderboard(period: LeaderboardPeriod, limit = 10): Promise<LeaderboardEntry[]> {
    return getLeaderboardOp(this.ctx, period, limit);
  }

  getUserRank(userId: string, period: LeaderboardPeriod): Promise<number | null> {
    return getUserRankOp(this.ctx, userId, period);
  }

  setLeaderboardPreferences(
    userId: string,
    preferences: { showOnLeaderboard?: boolean; displayName?: string; shareProgress?: boolean }
  ): Promise<void> {
    return setLeaderboardPreferencesOp(this.ctx, userId, preferences);
  }

  exportUserData(userId: string): Promise<GamificationExport> {
    return exportUserDataOp(this.ctx, userId);
  }

  importUserData(
    userId: string,
    data: GamificationExport,
    options: { overwrite?: boolean; mergeProfile?: boolean } = {}
  ): Promise<{
    success: boolean;
    imported: { badges: number; challenges: number; behaviorTools: number; moodLogs: number };
  }> {
    return importUserDataOp(this.ctx, userId, data, options);
  }

  deleteUserData(userId: string): Promise<boolean> {
    return deleteUserDataOp(this.ctx, userId);
  }

  private cacheProfile(userId: string, profile: GamificationProfile): void {
    this.profileCache.set(cleanForFirestore(userId), {
      data: profile,
      expires: Date.now() + this.CACHE_TTL,
    });
  }
}

let storeInstance: MayaGamificationStore | null = null;

export function getGamificationStore(): MayaGamificationStore {
  if (!storeInstance) {
    storeInstance = new MayaGamificationStore();
  }
  return storeInstance;
}

export async function initializeMayaGamificationStore(): Promise<MayaGamificationStore> {
  const store = getGamificationStore();
  await store.initialize();
  return store;
}

export default MayaGamificationStore;
