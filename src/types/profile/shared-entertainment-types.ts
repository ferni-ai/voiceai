/**
 * Shared Entertainment Profile Types
 *
 * Single source of truth for music memory and game memory types shared
 * between `user-profile.ts` and `src/types/profile/entertainment.ts`.
 *
 * @module types/profile/shared-entertainment-types
 */

/**
 * 🎧 Music preferences learned across sessions
 */
export interface MusicMemory {
  /** Artists they've requested or enjoyed */
  favoriteArtists: string[];
  /** Genres they gravitate toward */
  favoriteGenres: string[];
  /** Artists/genres they've skipped or disliked */
  dislikedArtists: string[];
  /** Total tracks played across all sessions */
  totalTracksPlayed: number;
  /** Last artist played */
  lastPlayedArtist?: string;
  /** Last track played */
  lastPlayedTrack?: string;
  /** Time of day they usually listen */
  preferredMusicTimes?: Array<'morning' | 'afternoon' | 'evening' | 'night'>;
  /** Moods when they tend to want music */
  musicMoods?: string[];
  /** Music preferences by mood (mood -> list of artists/genres) */
  moodMusicPreferences?: Record<string, string[]>;
  /** Special music moments shared with the user */
  sharedMoments?: Array<{ description: string; artist: string; timestamp: number }>;
  /** Last updated */
  updatedAt?: Date;
}

/**
 * Stats for a specific game type
 */
interface GameTypeStats {
  gamesPlayed: number;
  highScore: number;
  totalScore: number;
  averageScore: number;
  lastPlayed: Date;
  winRate?: number;
}

/**
 * A single game session record
 */
export interface GameSessionRecord {
  gameType: string;
  score: number;
  roundsPlayed: number;
  durationSeconds: number;
  playedAt: Date;
  personaId: string;
  highlights?: string[];
}

/**
 * Affinity score for a genre or decade
 */
export interface AffinityScore {
  category: string;
  correctGuesses: number;
  totalAttempts: number;
  avgGuessTimeMs: number;
  successRate: number;
  affinityScore: number;
}

/**
 * Game milestone achievement
 */
export interface GameMilestone {
  type:
    | 'first_game'
    | 'first_perfect_round'
    | 'ten_games'
    | 'fifty_games'
    | 'fastest_guess'
    | 'high_score_beaten'
    | 'genre_master'
    | 'decade_specialist'
    | 'streak_five'
    | 'streak_ten'
    | 'music_savant';
  achievedAt: Date;
  gameType: string;
  context?: string;
  celebrated: boolean;
}

/**
 * Musical personality trait
 */
export interface MusicalPersonalityTrait {
  trait:
    | 'nostalgic'
    | 'eclectic'
    | 'genre_loyal'
    | 'decade_specialist'
    | 'quick_ear'
    | 'thoughtful'
    | 'adventurous'
    | 'classic_lover'
    | 'deep_cuts_fan'
    | 'lyric_focused'
    | 'vibe_chaser';
  confidence: number;
  evidence: string[];
  updatedAt: Date;
}

/**
 * Guess timing record
 */
export interface GuessTimingRecord {
  /** Song or item guessed */
  item: string;
  /** Time to guess in milliseconds */
  guessTimeMs: number;
  /** Was it correct */
  correct: boolean;
  /** Genre if known */
  genre?: string;
  /** Decade if known */
  decade?: string;
  /** When this happened */
  timestamp: Date;
}

/**
 * Complete game memory for a user
 */
export interface GameMemory {
  /** Stats by game type */
  gameStats: Record<string, GameTypeStats>;
  /** Recent game sessions (last 20) */
  recentGames: GameSessionRecord[];
  /** Favorite games (most played) */
  favoriteGames: string[];
  /** Total games played across all types */
  totalGamesPlayed: number;
  /** Last game played */
  lastGamePlayed?: {
    gameType: string;
    playedAt: Date;
    score: number;
  };
  /** Songs they've correctly guessed in Name That Tune */
  songsGuessedCorrectly?: string[];
  /** Their Desert Island picks (memorable!) */
  desertIslandPicks?: string[];

  /** Genre affinity scores */
  genreAffinities?: Record<string, AffinityScore>;
  /** Decade affinity scores */
  decadeAffinities?: Record<string, AffinityScore>;
  /** Recent guess timing records (for calculating averages) */
  recentGuessTimings?: GuessTimingRecord[];
  /** Fastest guess ever (milliseconds) */
  fastestGuessMs?: number;
  /** Fastest guess song */
  fastestGuessSong?: string;
  /** Current correct streak */
  currentStreak?: number;
  /** Best streak ever */
  bestStreak?: number;
  /** Milestones achieved */
  milestones?: GameMilestone[];
  /** Musical personality traits detected */
  musicalPersonality?: MusicalPersonalityTrait[];
  /** Difficulty preference (auto-adjusted) */
  preferredDifficulty?: 'easy' | 'medium' | 'hard' | 'adaptive';
  /** Current adaptive difficulty multiplier (0.5-2.0) */
  adaptiveDifficultyMultiplier?: number;
  /** Topics/themes mentioned in conversation that relate to music */
  conversationMusicHints?: Array<{
    topic: string;
    relatedArtists?: string[];
    relatedGenres?: string[];
    mentionedAt: Date;
  }>;

  /** Last updated */
  updatedAt: Date;
}
