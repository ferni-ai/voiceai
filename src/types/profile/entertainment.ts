/**
 * Entertainment Aggregate
 *
 * User's music and game preferences learned over time.
 * These make Ferni feel like they truly know the user.
 */

import type {
  AffinityScore,
  GameMemory,
  GameMilestone,
  GameSessionRecord,
  MusicMemory,
  MusicalPersonalityTrait,
} from './shared-entertainment-types.js';
export type GameTypeStats = GameMemory['gameStats'][string];
export type {
  AffinityScore,
  GameMemory,
  GameMilestone,
  GameSessionRecord,
  MusicMemory,
  MusicalPersonalityTrait,
};

// ============================================================================
// ENTERTAINMENT PROFILE
// ============================================================================

/**
 * Complete entertainment profile
 */
export interface EntertainmentProfile {
  music?: MusicMemory;
  games?: GameMemory;
}

// ============================================================================
// FACTORY
// ============================================================================

/**
 * Create default entertainment profile
 */
export function createEntertainmentProfile(): EntertainmentProfile {
  return {
    music: {
      favoriteArtists: [],
      favoriteGenres: [],
      dislikedArtists: [],
      totalTracksPlayed: 0,
    },
    games: {
      gameStats: {},
      recentGames: [],
      favoriteGames: [],
      totalGamesPlayed: 0,
      updatedAt: new Date(),
    },
  };
}
