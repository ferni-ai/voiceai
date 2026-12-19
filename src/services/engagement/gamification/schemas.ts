/**
 * Maya Gamification Schemas & Pure Helpers
 *
 * Zod validation schemas, TypeScript domain types, and pure level/calendar/title
 * calculation helpers for Maya's gamification system.
 *
 * @module services/engagement/gamification/schemas
 */

import { z } from 'zod';

// Badge earned by user
export const EarnedBadgeSchema = z.object({
  id: z.string(),
  badgeId: z.string(),
  userId: z.string(),
  earnedAt: z.string().datetime(),
  rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']),
  category: z.string(),
  xpAwarded: z.number().default(50),
});
export type EarnedBadge = z.infer<typeof EarnedBadgeSchema>;

// User's gamification profile
export const GamificationProfileSchema = z.object({
  userId: z.string(),
  totalXP: z.number().min(0).default(0),
  level: z.number().min(1).default(1),
  currentTitle: z.string().default('newcomer'),
  titleTier: z.number().min(1).max(10).default(1),

  // Counts (for quick access without aggregations)
  badgeCount: z.number().default(0),
  challengesCompleted: z.number().default(0),

  // Stats
  stats: z.object({
    totalHabitsCreated: z.number().default(0),
    totalCompletions: z.number().default(0),
    longestStreak: z.number().default(0),
    currentStreak: z.number().default(0),
    domainsExplored: z.array(z.string()).default([]),
    behaviorToolsUsed: z.array(z.string()).default([]),
    comebacks: z.number().default(0),
    weeklyReflections: z.number().default(0),
  }),

  // Preferences
  preferences: z
    .object({
      showOnLeaderboard: z.boolean().default(true),
      displayName: z.string().optional(), // For leaderboard (privacy)
      shareProgress: z.boolean().default(false),
    })
    .default({
      showOnLeaderboard: true,
      shareProgress: false,
    }),

  // Timestamps
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lastActiveAt: z.string().datetime(),
});
export type GamificationProfile = z.infer<typeof GamificationProfileSchema>;

// Challenge progress
export const ChallengeProgressSchema = z.object({
  id: z.string(),
  challengeType: z.string(),
  userId: z.string(),
  status: z.enum(['active', 'completed', 'abandoned']),
  startDate: z.string().datetime(),
  endDate: z.string().datetime().optional(),
  currentDay: z.number().min(0),
  totalDays: z.number().default(30),
  completedDays: z.array(z.number()),
  skippedDays: z.array(z.number()).default([]),
  actions: z.record(z.string(), z.any()).default({}),
  notes: z.string().optional(),
  xpEarned: z.number().default(0),
});
export type ChallengeProgress = z.infer<typeof ChallengeProgressSchema>;

// Behavior tool usage
export const BehaviorToolUsageSchema = z.object({
  id: z.string(),
  toolType: z.enum([
    'four_tendencies',
    'identity_shift',
    'habit_break',
    'environment_design',
    'temptation_bundle',
    'setback_recovery',
    'accountability',
    'habit_audit',
    'circle_of_influence',
  ]),
  userId: z.string(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  data: z.record(z.string(), z.any()), // Tool-specific data
  status: z.enum(['active', 'completed', 'paused']).default('active'),
});
export type BehaviorToolUsage = z.infer<typeof BehaviorToolUsageSchema>;

// Mood log entry
export const MoodLogSchema = z.object({
  id: z.string(),
  userId: z.string(),
  date: z.string().datetime(),
  mood: z.number().min(1).max(10),
  energy: z.number().min(1).max(10),
  notes: z.string().optional(),
  tags: z.array(z.string()).default([]),
  correlations: z.record(z.string(), z.any()).optional(),
});
export type MoodLog = z.infer<typeof MoodLogSchema>;

// Leaderboard entry
export const LeaderboardEntrySchema = z.object({
  id: z.string(),
  userId: z.string(),
  displayName: z.string(),
  xp: z.number(),
  level: z.number(),
  title: z.string(),
  titleEmoji: z.string(),
  badgeCount: z.number(),
  rank: z.number().optional(),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  lastUpdated: z.string().datetime(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

// Export data (for backup)
export const GamificationExportSchema = z.object({
  version: z.string().default('1.0'),
  exportedAt: z.string().datetime(),
  userId: z.string(),
  profile: GamificationProfileSchema,
  badges: z.array(EarnedBadgeSchema),
  challenges: z.array(ChallengeProgressSchema),
  behaviorTools: z.array(BehaviorToolUsageSchema),
  moodLogs: z.array(MoodLogSchema),
});
export type GamificationExport = z.infer<typeof GamificationExportSchema>;

export function createDefaultProfile(userId: string, nowIso: string): GamificationProfile {
  return {
    userId,
    totalXP: 0,
    level: 1,
    currentTitle: 'newcomer',
    titleTier: 1,
    badgeCount: 0,
    challengesCompleted: 0,
    stats: {
      totalHabitsCreated: 0,
      totalCompletions: 0,
      longestStreak: 0,
      currentStreak: 0,
      domainsExplored: [],
      behaviorToolsUsed: [],
      comebacks: 0,
      weeklyReflections: 0,
    },
    preferences: {
      showOnLeaderboard: true,
      shareProgress: false,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
    lastActiveAt: nowIso,
  };
}

export function calculateLevel(xp: number): number {
  return Math.floor(Math.sqrt(xp / 100)) + 1;
}

export function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday start
  return new Date(d.setDate(diff));
}

export function getMonthStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function getTitleEmoji(title: string): string {
  const emojis: Record<string, string> = {
    newcomer: '🌱',
    habit_seeker: '🔍',
    habit_starter: '🚀',
    habit_builder: '🏗️',
    habit_practitioner: '🎯',
    habit_journeyman: '🛤️',
    habit_expert: '⭐',
    habit_master: '🏆',
    habit_sage: '🧙',
    habit_legend: '👑',
  };
  return emojis[title] || '🌱';
}
