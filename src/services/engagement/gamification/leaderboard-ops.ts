/**
 * Gamification Leaderboard Operations
 *
 * Handles weekly, monthly, and all-time leaderboard entry updates, rankings,
 * and privacy opt-out preferences under `maya_leaderboards/{period}/entries`.
 *
 * @module services/engagement/gamification/leaderboard-ops
 */

import { getLogger } from '../../../utils/safe-logger.js';
import {
  type GamificationStoreContext,
  leaderboardEntriesCollection,
  type LeaderboardPeriod,
} from './db-types.js';
import {
  getMonthStart,
  getTitleEmoji,
  getWeekStart,
  type LeaderboardEntry,
  LeaderboardEntrySchema,
} from './schemas.js';

export async function updateLeaderboardEntryOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<void> {
  const db = await ctx.ensureDb();
  if (!db) {
    return;
  }

  const profile = await ctx.getProfile(userId);
  if (!profile.preferences.showOnLeaderboard) {
    return;
  }

  const now = new Date();
  const weekStart = getWeekStart(now);
  const monthStart = getMonthStart(now);

  const entry: LeaderboardEntry = {
    id: userId,
    userId,
    displayName: profile.preferences.displayName || `Player${userId.slice(-4)}`,
    xp: profile.totalXP,
    level: profile.level,
    title: profile.currentTitle,
    titleEmoji: getTitleEmoji(profile.currentTitle),
    badgeCount: profile.badgeCount,
    periodStart: weekStart.toISOString(),
    periodEnd: now.toISOString(),
    lastUpdated: now.toISOString(),
  };

  try {
    await leaderboardEntriesCollection(db, 'weekly').doc(userId).set(ctx.cleanForFirestore(entry));
    await leaderboardEntriesCollection(db, 'monthly')
      .doc(userId)
      .set(ctx.removeUndefined({ ...entry, periodStart: monthStart.toISOString() }));
    await leaderboardEntriesCollection(db, 'all_time')
      .doc(userId)
      .set(ctx.cleanForFirestore(entry));
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to update leaderboard');
  }
}

export async function getLeaderboardOp(
  ctx: GamificationStoreContext,
  period: LeaderboardPeriod,
  limit = 10
): Promise<LeaderboardEntry[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await leaderboardEntriesCollection(db, period)
      .orderBy('xp', 'desc')
      .limit(limit)
      .get();

    return snapshot.docs.map((doc, index) => ({
      ...LeaderboardEntrySchema.parse(doc.data()),
      rank: index + 1,
    }));
  } catch (error) {
    getLogger().error({ error, period }, 'Failed to get leaderboard');
    return [];
  }
}

export async function getUserRankOp(
  ctx: GamificationStoreContext,
  userId: string,
  period: LeaderboardPeriod
): Promise<number | null> {
  const db = await ctx.ensureDb();
  if (!db) {
    return null;
  }

  try {
    const profile = await ctx.getProfile(userId);
    const snapshot = await leaderboardEntriesCollection(db, period)
      .where('xp', '>', profile.totalXP)
      .count()
      .get();

    return snapshot.data().count + 1;
  } catch (error) {
    getLogger().error({ error, userId, period }, 'Failed to get user rank');
    return null;
  }
}

export async function setLeaderboardPreferencesOp(
  ctx: GamificationStoreContext,
  userId: string,
  preferences: {
    showOnLeaderboard?: boolean;
    displayName?: string;
    shareProgress?: boolean;
  }
): Promise<void> {
  const profile = await ctx.getProfile(userId);
  await ctx.updateProfile(userId, {
    preferences: {
      ...profile.preferences,
      ...preferences,
    },
  });

  const db = ctx.getDb();
  if (preferences.showOnLeaderboard === false && db) {
    try {
      await Promise.all([
        leaderboardEntriesCollection(db, 'weekly').doc(userId).delete(),
        leaderboardEntriesCollection(db, 'monthly').doc(userId).delete(),
        leaderboardEntriesCollection(db, 'all_time').doc(userId).delete(),
      ]);
      getLogger().info({ userId }, 'Removed from leaderboards');
    } catch (error) {
      getLogger().warn({ error, userId }, 'Failed to remove from leaderboards');
    }
  }
}
