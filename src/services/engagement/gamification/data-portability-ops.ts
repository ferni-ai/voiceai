/**
 * Gamification Backup Export, Import & Deletion Operations
 *
 * Handles full user gamification export, backup restore/merge, and batched
 * GDPR-style deletion across profile, subcollections, and leaderboards.
 *
 * @module services/engagement/gamification/data-portability-ops
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getUserBadgesOp, hasBadgeOp } from './badge-and-challenge-ops.js';
import {
  FIRESTORE_BATCH_LIMIT,
  type GamificationStoreContext,
  leaderboardEntriesCollection,
  userGamificationCollection,
  userSubcollectionItems,
} from './db-types.js';
import {
  type BehaviorToolUsage,
  BehaviorToolUsageSchema,
  type ChallengeProgress,
  ChallengeProgressSchema,
  type GamificationExport,
  GamificationExportSchema,
} from './schemas.js';
import { getMoodLogsOp } from './tool-and-mood-ops.js';

export async function exportUserDataOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<GamificationExport> {
  const profile = await ctx.getProfile(userId);
  const badges = await getUserBadgesOp(ctx, userId);

  let challenges: ChallengeProgress[] = [];
  const db = await ctx.ensureDb();
  if (db) {
    try {
      const snapshot = await userSubcollectionItems(db, userId, 'challenges').get();
      challenges = snapshot.docs.map((doc) => ChallengeProgressSchema.parse(doc.data()));
    } catch {
      // Ignore errors, return empty
    }
  }

  let behaviorTools: BehaviorToolUsage[] = [];
  const currentDb = ctx.getDb();
  if (currentDb) {
    try {
      const snapshot = await userSubcollectionItems(currentDb, userId, 'behavior_tools').get();
      behaviorTools = snapshot.docs.map((doc) => BehaviorToolUsageSchema.parse(doc.data()));
    } catch {
      // Ignore
    }
  }

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const moodLogs = await getMoodLogsOp(ctx, userId, ninetyDaysAgo, new Date());

  const exportData: GamificationExport = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    userId,
    profile,
    badges,
    challenges,
    behaviorTools,
    moodLogs,
  };

  return GamificationExportSchema.parse(exportData);
}

export async function importUserDataOp(
  ctx: GamificationStoreContext,
  userId: string,
  data: GamificationExport,
  options: {
    overwrite?: boolean;
    mergeProfile?: boolean;
  } = {}
): Promise<{
  success: boolean;
  imported: { badges: number; challenges: number; behaviorTools: number; moodLogs: number };
}> {
  const validated = GamificationExportSchema.parse(data);
  const db = await ctx.ensureDb();

  if (!db) {
    return {
      success: false,
      imported: { badges: 0, challenges: 0, behaviorTools: 0, moodLogs: 0 },
    };
  }

  const imported = { badges: 0, challenges: 0, behaviorTools: 0, moodLogs: 0 };

  try {
    if (options.mergeProfile) {
      const currentProfile = await ctx.getProfile(userId);
      await ctx.updateProfile(userId, {
        totalXP: Math.max(currentProfile.totalXP, validated.profile.totalXP),
        stats: {
          ...currentProfile.stats,
          longestStreak: Math.max(
            currentProfile.stats.longestStreak,
            validated.profile.stats.longestStreak
          ),
          totalCompletions: Math.max(
            currentProfile.stats.totalCompletions,
            validated.profile.stats.totalCompletions
          ),
          domainsExplored: [
            ...new Set([
              ...currentProfile.stats.domainsExplored,
              ...validated.profile.stats.domainsExplored,
            ]),
          ],
          behaviorToolsUsed: [
            ...new Set([
              ...currentProfile.stats.behaviorToolsUsed,
              ...validated.profile.stats.behaviorToolsUsed,
            ]),
          ],
        },
      });
    } else if (options.overwrite) {
      await ctx.updateProfile(userId, validated.profile);
    }

    for (const badge of validated.badges) {
      const exists = await hasBadgeOp(ctx, userId, badge.badgeId);
      if (!exists || options.overwrite) {
        await userSubcollectionItems(db, userId, 'badges')
          .doc(badge.badgeId)
          .set(ctx.removeUndefined({ ...badge, userId }));
        imported.badges++;
      }
    }

    for (const challenge of validated.challenges) {
      await userSubcollectionItems(db, userId, 'challenges')
        .doc(challenge.id)
        .set(ctx.removeUndefined({ ...challenge, userId }));
      imported.challenges++;
    }

    for (const tool of validated.behaviorTools) {
      await userSubcollectionItems(db, userId, 'behavior_tools')
        .doc(tool.id)
        .set(ctx.removeUndefined({ ...tool, userId }));
      imported.behaviorTools++;
    }

    for (const log of validated.moodLogs) {
      await userSubcollectionItems(db, userId, 'mood_logs')
        .doc(log.id)
        .set(ctx.removeUndefined({ ...log, userId }));
      imported.moodLogs++;
    }

    getLogger().info({ userId, imported }, '📥 Gamification data imported');
    return { success: true, imported };
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to import gamification data');
    return { success: false, imported };
  }
}

export async function deleteUserDataOp(
  ctx: GamificationStoreContext,
  userId: string
): Promise<boolean> {
  const db = await ctx.ensureDb();
  if (!db) {
    return false;
  }

  try {
    const userGamificationRef = userGamificationCollection(db, userId);

    const subcollections = ['badges', 'challenges', 'behavior_tools', 'mood_logs'] as const;
    for (const subcol of subcollections) {
      const snapshot = await userGamificationRef.doc(subcol).collection('items').get();
      const { docs } = snapshot;

      for (let i = 0; i < docs.length; i += FIRESTORE_BATCH_LIMIT) {
        const chunk = docs.slice(i, i + FIRESTORE_BATCH_LIMIT);
        const batch = db.batch();
        chunk.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
    }

    const finalBatch = db.batch();
    finalBatch.delete(userGamificationRef.doc('profile'));
    finalBatch.delete(leaderboardEntriesCollection(db, 'weekly').doc(userId));
    finalBatch.delete(leaderboardEntriesCollection(db, 'monthly').doc(userId));
    finalBatch.delete(leaderboardEntriesCollection(db, 'all_time').doc(userId));
    await finalBatch.commit();

    ctx.clearProfileCache(userId);

    getLogger().info({ userId }, '🗑️ Gamification data deleted');
    return true;
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to delete gamification data');
    return false;
  }
}
