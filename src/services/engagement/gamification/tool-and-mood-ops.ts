/**
 * Gamification Behavior Tool & Mood Log Subcollection Operations
 *
 * Handles persistence and querying for behavior science tool usage and mood
 * logs under `users/{userId}/maya_gamification/{behavior_tools|mood_logs}/items`.
 *
 * @module services/engagement/gamification/tool-and-mood-ops
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { type GamificationStoreContext, userSubcollectionItems } from './db-types.js';
import {
  type BehaviorToolUsage,
  BehaviorToolUsageSchema,
  type MoodLog,
  MoodLogSchema,
} from './schemas.js';

export async function saveBehaviorToolOp(
  ctx: GamificationStoreContext,
  userId: string,
  tool: Omit<BehaviorToolUsage, 'id' | 'createdAt' | 'updatedAt'>
): Promise<BehaviorToolUsage> {
  const newTool: BehaviorToolUsage = {
    ...tool,
    id: `tool_${tool.toolType}_${Date.now()}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const validated = BehaviorToolUsageSchema.parse(newTool);
  const db = await ctx.ensureDb();

  if (db) {
    try {
      await userSubcollectionItems(db, userId, 'behavior_tools')
        .doc(validated.id)
        .set(ctx.cleanForFirestore(validated));

      const profile = await ctx.getProfile(userId);
      if (!profile.stats.behaviorToolsUsed.includes(tool.toolType)) {
        await ctx.updateProfile(userId, {
          stats: {
            ...profile.stats,
            behaviorToolsUsed: [...profile.stats.behaviorToolsUsed, tool.toolType],
          },
        });
        await ctx.addXP(userId, 30, `Used ${tool.toolType} tool`);
      }

      getLogger().info({ userId, toolType: tool.toolType }, '🔬 Behavior tool saved');
    } catch (error) {
      getLogger().error({ error, userId }, 'Failed to save behavior tool');
    }
  }

  return validated;
}

export async function getBehaviorToolsByTypeOp(
  ctx: GamificationStoreContext,
  userId: string,
  toolType: BehaviorToolUsage['toolType']
): Promise<BehaviorToolUsage[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'behavior_tools')
      .where('toolType', '==', toolType)
      .orderBy('createdAt', 'desc')
      .get();

    return snapshot.docs.map((doc) => BehaviorToolUsageSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId, toolType }, 'Failed to get behavior tools');
    return [];
  }
}

export async function logMoodOp(
  ctx: GamificationStoreContext,
  userId: string,
  mood: Omit<MoodLog, 'id'>
): Promise<MoodLog> {
  const newLog: MoodLog = {
    ...mood,
    id: `mood_${Date.now()}`,
  };

  const validated = MoodLogSchema.parse(newLog);
  const db = await ctx.ensureDb();

  if (db) {
    try {
      await userSubcollectionItems(db, userId, 'mood_logs')
        .doc(validated.id)
        .set(ctx.cleanForFirestore(validated));

      getLogger().debug({ userId, mood: mood.mood, energy: mood.energy }, '📊 Mood logged');
    } catch (error) {
      getLogger().error({ error, userId }, 'Failed to log mood');
    }
  }

  return validated;
}

export async function getMoodLogsOp(
  ctx: GamificationStoreContext,
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<MoodLog[]> {
  const db = await ctx.ensureDb();
  if (!db) {
    return [];
  }

  try {
    const snapshot = await userSubcollectionItems(db, userId, 'mood_logs')
      .where('date', '>=', startDate.toISOString())
      .where('date', '<=', endDate.toISOString())
      .orderBy('date', 'desc')
      .get();

    return snapshot.docs.map((doc) => MoodLogSchema.parse(doc.data()));
  } catch (error) {
    getLogger().error({ error, userId }, 'Failed to get mood logs');
    return [];
  }
}
