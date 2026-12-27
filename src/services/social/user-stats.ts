/**
 * Social game stats per user, shared by every API instance.
 *
 * Stats lived in a Map in each process, so every Cloud Run instance kept its
 * own leaderboard and a game recorded on one instance didn't count on another.
 * Each user's stats are now one record (social_user_stats/<uid>, see
 * shared-records); every change is a transaction, so results recorded at once
 * on two instances both count. Only users who recorded a game or finished a
 * challenge have a record: reading stats never creates one. Records are
 * long-lived (no ttlAt); account deletion removes them.
 *
 * Moved out of leaderboards.ts, which re-exports these functions.
 *
 * @module services/social/user-stats
 */
import { getLogger } from '../../utils/safe-logger.js';
import { isValidGameType } from './game-types.js';
import { sharedRecords } from './shared-records.js';
import { calculateLevel, XP_CONFIG } from './xp.js';
import type { GameStats, UserStats } from './leaderboards.js';

const log = getLogger();

// ============================================================================
// STORAGE
// ============================================================================

const stats = sharedRecords<UserStats>('social_user_stats', {
  dateFields: ['lastPlayedAt', 'createdAt', 'updatedAt'],
});

// The closed list of game types (they become Firestore field paths, gameStats.<type>).
export { isValidGameType };

/**
 * A user's stats for one game type, if they have any: an own property only,
 * so a key like "__proto__" can never reach Object.prototype.
 */
export function ownGameStats(stats: UserStats, gameType: string): GameStats | undefined {
  return Object.hasOwn(stats.gameStats, gameType) ? stats.gameStats[gameType] : undefined;
}

/** Nested dates come back from the store as strings. */
function revive(record: UserStats): UserStats {
  // fromEntries defines own properties; assigning gameStats[type] would run the __proto__ setter.
  const gameStats: Record<string, GameStats> = Object.fromEntries(
    Object.entries(record.gameStats ?? {}).map(([type, g]) => [
      type,
      { ...g, lastPlayedAt: g.lastPlayedAt ? new Date(g.lastPlayedAt) : null },
    ])
  );
  return { ...record, gameStats };
}

export function createInitialStats(userId: string, displayName: string): UserStats {
  const now = new Date();
  return {
    userId,
    displayName,
    totalGamesPlayed: 0,
    totalScore: 0,
    totalXP: 0,
    level: 1,
    gameStats: {},
    currentStreak: 0,
    longestStreak: 0,
    lastPlayedAt: null,
    challengesWon: 0,
    challengesLost: 0,
    perfectGames: 0,
    createdAt: now,
    updatedAt: now,
  };
}

// ============================================================================
// USER STATS
// ============================================================================

/**
 * A user's stats, or fresh (unsaved) stats when they have none yet
 */
export async function getUserStats(userId: string, displayName?: string): Promise<UserStats> {
  const record = await stats.get(userId);
  return record ? revive(record) : createInitialStats(userId, displayName || 'Player');
}

/** One game result applied to a copy of `current` (pure: transactions may retry it). */
function applyGameResult(
  current: UserStats,
  gameType: string,
  result: {
    score: number;
    correctAnswers: number;
    totalQuestions: number;
    timeMs: number;
    usedHints: boolean;
  }
): { stats: UserStats; xpEarned: number } {
  const stats = structuredClone(revive(current));
  const now = new Date();

  // Update overall stats
  stats.totalGamesPlayed++;
  stats.totalScore += result.score;

  // Calculate XP earned
  let xpEarned = XP_CONFIG.gameComplete;
  xpEarned += result.correctAnswers * XP_CONFIG.correctAnswer;

  const isPerfect = result.correctAnswers === result.totalQuestions;
  if (isPerfect) {
    xpEarned += XP_CONFIG.perfectGame;
    stats.perfectGames++;
  }

  if (!result.usedHints) {
    xpEarned = Math.floor(xpEarned * XP_CONFIG.firstTryBonus);
  }

  // Update streak
  const lastPlayed = stats.lastPlayedAt;
  if (lastPlayed) {
    const hoursSinceLast = (now.getTime() - lastPlayed.getTime()) / (1000 * 60 * 60);
    if (hoursSinceLast > 48) {
      // Streak broken
      stats.currentStreak = 1;
    } else if (hoursSinceLast > 20) {
      // New day, increment streak
      stats.currentStreak++;
    }
    // else same day, don't change streak
  } else {
    stats.currentStreak = 1;
  }

  // Streak bonuses
  if (stats.currentStreak >= 3 && stats.currentStreak % 3 === 0) {
    xpEarned += XP_CONFIG.streak3;
  }
  if (stats.currentStreak === 7) {
    xpEarned += XP_CONFIG.streak7;
  }
  if (stats.currentStreak === 30) {
    xpEarned += XP_CONFIG.streak30;
  }

  stats.longestStreak = Math.max(stats.longestStreak, stats.currentStreak);
  stats.totalXP += xpEarned;
  stats.level = calculateLevel(stats.totalXP);
  stats.lastPlayedAt = now;
  stats.updatedAt = now;

  // Update game-specific stats (own properties only; a computed key defines one)
  const gameStats: GameStats = {
    ...(ownGameStats(stats, gameType) ?? {
      gameType,
      gamesPlayed: 0,
      totalScore: 0,
      highScore: 0,
      averageScore: 0,
      accuracy: 0,
      lastPlayedAt: null,
    }),
  };
  stats.gameStats = { ...stats.gameStats, [gameType]: gameStats };
  gameStats.gamesPlayed++;
  gameStats.totalScore += result.score;
  gameStats.highScore = Math.max(gameStats.highScore, result.score);
  gameStats.averageScore = Math.round(gameStats.totalScore / gameStats.gamesPlayed);
  gameStats.accuracy = Math.round(
    (gameStats.accuracy * (gameStats.gamesPlayed - 1) +
      (result.correctAnswers / result.totalQuestions) * 100) /
      gameStats.gamesPlayed
  );
  if (result.timeMs) {
    gameStats.fastestTimeMs = gameStats.fastestTimeMs
      ? Math.min(gameStats.fastestTimeMs, result.timeMs)
      : result.timeMs;
  }
  gameStats.lastPlayedAt = now;

  return { stats, xpEarned };
}

/**
 * Update user stats after a game (atomically, so concurrent results all count)
 */
export async function updateUserStats(
  userId: string,
  gameType: string,
  result: {
    score: number;
    correctAnswers: number;
    totalQuestions: number;
    timeMs: number;
    usedHints: boolean;
  }
): Promise<UserStats> {
  // Routes check this too; here it guards every other caller.
  if (!isValidGameType(gameType)) throw new Error(`Unknown game type: ${gameType}`);
  let xpEarned = 0;
  const updated = await stats.upsert(userId, (current) => {
    const applied = applyGameResult(
      current ?? createInitialStats(userId, 'Player'),
      gameType,
      result
    );
    xpEarned = applied.xpEarned;
    return applied.stats;
  });
  const saved = revive(updated as UserStats);
  log.debug({ userId, gameType, xpEarned, newLevel: saved.level }, '📊 Stats updated');
  return saved;
}

/** The `limit` users with the highest `field` (e.g. totalScore), highest first. */
export async function topUserStats(field: string, limit: number): Promise<UserStats[]> {
  return (await stats.top(field, limit)).map(revive);
}

/** Account deletion: remove the user's stats (they leave every leaderboard). */
export async function deleteUserStats(userId: string): Promise<void> {
  await stats.remove(userId);
}
