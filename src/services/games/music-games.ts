/**
 * 🎵 Music Games
 *
 * Factory and memory wiring for music-based games. Each individual game
 * implementation lives in a sibling module under ./music-games/.
 *
 * ✨ "MORE THAN HUMAN" FEATURES:
 * - Memory-powered song selection (picks songs based on user history)
 * - Adaptive difficulty (easier/harder based on performance)
 * - Genre/decade affinity tracking
 * - Personality-driven feedback
 */

import type { GameMemory } from '../../types/user-profile.js';
import type { IGameImplementation } from './game-engine.js';
import { DesertIslandDiscsGame } from './music-games/desert-island-discs-game.js';
import { setSharedGameMemory } from './music-games/game-memory-ref.js';
import { MoodDJChallengeGame } from './music-games/mood-dj-challenge-game.js';
import { NameThatTuneGame } from './music-games/name-that-tune-game.js';
import { OneWordSongGame } from './music-games/one-word-song-game.js';
import { ThisOrThatGame } from './music-games/this-or-that-game.js';
import {
  DecadeChallengeGame,
  FinishTheLyricGame,
  setGameMemoryForNewGames,
} from './new-music-games.js';
import type { GameType } from './types.js';

/**
 * Set game memory for intelligence features
 */
export function setGameMemoryForGames(memory: GameMemory | null): void {
  setSharedGameMemory(memory);
  setGameMemoryForNewGames(memory);
}

export function getMusicGameImplementation(
  gameType: GameType,
  personaId: string
): IGameImplementation | null {
  switch (gameType) {
    case 'name-that-tune':
      return new NameThatTuneGame(personaId);
    case 'one-word-song':
      return new OneWordSongGame(personaId);
    case 'desert-island-discs':
      return new DesertIslandDiscsGame(personaId);
    case 'this-or-that':
      return new ThisOrThatGame(personaId);
    case 'mood-dj-challenge':
      return new MoodDJChallengeGame(personaId);
    case 'finish-the-lyric':
      return new FinishTheLyricGame();
    case 'decade-challenge':
      return new DecadeChallengeGame();
    default:
      return null;
  }
}
