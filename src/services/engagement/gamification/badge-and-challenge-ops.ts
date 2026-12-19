/**
 * Gamification Badge & Challenge Subcollection Operations
 *
 * Handles persistence and querying for earned badges and challenge progress
 * under `users/{userId}/maya_gamification/{badges|challenges}/items`.
 *
 * @module services/engagement/gamification/badge-and-challenge-ops
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { type GamificationStoreContext, userSubcollectionItems } from './db-types.js';
import {
  type ChallengeProgress,
  ChallengeProgressSchema,
  type EarnedBadge,
  EarnedBadgeSchema,
} from './schemas.js';

export async function awardBadgeOp(
  ctx: GamificationStoreContext,
  userId: string,
  badge: Omit<EarnedBadge, 'id' | 'earnedAt'>
): Promise<EarnedBadge> {
  const earnedBadge: EarnedBadge = {
    ...badge,
    id: `badge_${badge.badgeId}_${Date.now()}`,
    earnedAt: new Date().toISOString(),
  };

  const validated = EarnedBadgeSchema.parse(earnedBadge);
  const db = await ctx.ensureDb();

  if (db) {
    try {
      await userSubcollectionItems(db, userId, 'badges')
        .doc(validated.badgeId)
        .set(ctx.cleanForFirestore(validated));

      const profile = await ctx.getProfile(userId);
      await ctx.updateProfile(userId, {
        badgeCount: profile.badgeCount + 1,
      });

      await ctx.addXP(userId, validated.xpAwarded, `Earned badge: ${validated.badgeId}`);

      getLogger().info({ userId, badgeId: badge.badgeId }, '🏅 Badge awarded');
    } catch (error) {
      getLogger().error({ error, userId, badgeId: badge.badgeId }, 'Failed to award badge');
    }
  }

  return validated;
}

export async function getUserBadgesOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<EarnedBadge[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'badges')
      .orderBy('earnedAt', 'desc')
      .get();

    return snapshot.docs.map((doc) => EarnedBadgeSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to get user badges');
    return [];
  }
}

export async function getBadgesByRarityOp(
  ctx: GamificationStoreContext,
  userId: string,
  rarity: EarnedBadge['rarity']
): Promise<EarnedBadge[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'badges')
      .where('rarity', '==', rarity)
      .get();

    return snapshot.docs.map((doc) => EarnedBadgeSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId, rarity }, 'Failed to query badges by rarity');
    return [];
  }
}

export async function hasBadgeOp(
  ctx: GamificationStoreContext,
  userId: string,
  badgeId: string
): Promise<boolean> {
  const db = await ctx.ensureDb();
  if (!db) {
    return false;
  }

  try {
    const doc = await userSubcollectionItems(db, userId, 'badges').doc(badgeId).get();
    return doc.exists;
  } catch {
    return false;
  }
}

export async function startChallengeOp(
  ctx: GamificationStoreContext,
  userId: string,
  challenge: Omit<ChallengeProgress, 'id' | 'startDate' | 'status'>
): Promise<ChallengeProgress> {
  const newChallenge: ChallengeProgress = {
    ...challenge,
    id: `challenge_${challenge.challengeType}_${Date.now()}`,
    startDate: new Date().toISOString(),
    status: 'active',
  };

  const validated = ChallengeProgressSchema.parse(newChallenge);
  const db = await ctx.ensureDb();

  if (db) {
    try {
      await userSubcollectionItems(db, userId, 'challenges')
        .doc(validated.id)
        .set(ctx.cleanForFirestore(validated));

      getLogger().info({ userId, challengeType: challenge.challengeType }, '🎯 Challenge started');
    } catch (error) {
      getLogger().error({ error, userId }, 'Failed to start challenge');
    }
  }

  return validated;
}

export async function updateChallengeOp(
  ctx: GamificationStoreContext,
  userId: string,
  challengeId: string,
  updates: Partial<ChallengeProgress>
): Promise<ChallengeProgress | null> {
  const db = await ctx.ensureDb();
  if (!db) {
    return null;
  }

  try {
    const docRef = userSubcollectionItems(db, userId, 'challenges').doc(challengeId);
    const doc = await docRef.get();
    if (!doc.exists) return null;

    const current = ChallengeProgressSchema.parse(doc.data());
    const updated = ChallengeProgressSchema.parse({ ...current, ...updates });

    await docRef.set(ctx.cleanForFirestore(updated));

    if (updates.status === 'completed' && current.status !== 'completed') {
      const profile = await ctx.getProfile(userId);
      await ctx.updateProfile(userId, {
        challengesCompleted: profile.challengesCompleted + 1,
      });
      await ctx.addXP(userId, 500, `Completed ${current.challengeType} challenge`);
    }

    return updated;
  } catch (error) {
    getLogger().error({ error, userId, challengeId }, 'Failed to update challenge');
    return null;
  }
}

export async function getActiveChallengesOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<ChallengeProgress[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'challenges')
      .where('status', '==', 'active')
      .get();

    return snapshot.docs.map((doc) => ChallengeProgressSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to get active challenges');
    return [];
  }
}

export async function getCompletedChallengesOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<ChallengeProgress[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'challenges')
      .where('status', '==', 'completed')
      .orderBy('endDate', 'desc')
      .get();

    return snapshot.docs.map((doc) => ChallengeProgressSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to get completed challenges');
    return [];
  }
}
