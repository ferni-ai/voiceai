/**
 * Music Games factory facade.
 *
 * Delegates each music game to a focused submodule under `./music-games/`
 * while preserving the public `setGameMemoryForGames` and
 * `getMusicGameImplementation` contract.
 *
 * @module services/games/music-games
 */

import type { GameMemory } from '../../types/user-profile.js';
import type { IGameImplementation } from './game-engine.js';
import type { GameType } from './types.js';
import {
  DecadeChallengeGame,
  FinishTheLyricGame,
  setGameMemoryForNewGames,
} from './new-music-games.js';
import { DesertIslandDiscsGame } from './music-games/desert-island-discs.js';
import { MoodDJChallengeGame } from './music-games/mood-dj-challenge.js';
import { NameThatTuneGame } from './music-games/name-that-tune.js';
import { OneWordSongGame } from './music-games/one-word-song.js';
import { setSharedGameMemory } from './music-games/shared.js';
import { ThisOrThatGame } from './music-games/this-or-that.js';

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
