/**
 * Shared Music Game Utilities
 *
 * Shared game-memory reference, persona-styled line selection, and typed
 * state serialization helpers shared across the music game implementations.
 *
 * @module services/games/music-games/game-memory-ref
 */

import type { GameMemory } from '../../../types/user-profile.js';
import type {
  DesertIslandDiscsData,
  MoodDJChallengeData,
  NameThatTuneData,
  OneWordSongData,
  ThisOrThatData,
} from '../types.js';

let sharedGameMemory: GameMemory | null = null;

export function getSharedGameMemory(): GameMemory | null {
  return sharedGameMemory;
}

export function setSharedGameMemory(memory: GameMemory | null): void {
  sharedGameMemory = memory;
}

export function pickRandomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function pickStyleLine(style: string, linesByStyle: Record<string, string[]>): string {
  const candidates = linesByStyle[style] || linesByStyle.warm;
  return pickRandomItem(candidates);
}

export function toStateRecord(state: object): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  return Object.assign(record, state);
}

export function asNameThatTuneData(
  gameData: Record<string, unknown>
): NameThatTuneData & Record<string, unknown> {
  if (!Array.isArray(gameData.acceptableAnswers) || !Array.isArray(gameData.playedSongs)) {
    throw new Error('Invalid NameThatTune gameData');
  }
  return gameData as NameThatTuneData & Record<string, unknown>;
}

export function asOneWordSongData(
  gameData: Record<string, unknown>
): OneWordSongData & Record<string, unknown> {
  if (!Array.isArray(gameData.usedWords) || !Array.isArray(gameData.playedSongs)) {
    throw new Error('Invalid OneWordSong gameData');
  }
  return gameData as OneWordSongData & Record<string, unknown>;
}

export function asDesertIslandDiscsData(
  gameData: Record<string, unknown>
): DesertIslandDiscsData & Record<string, unknown> {
  if (!Array.isArray(gameData.pickedSongs)) {
    throw new Error('Invalid DesertIslandDiscs gameData');
  }
  return gameData as DesertIslandDiscsData & Record<string, unknown>;
}

export function asThisOrThatData(
  gameData: Record<string, unknown>
): ThisOrThatData & Record<string, unknown> {
  if (!Array.isArray(gameData.choices)) {
    throw new Error('Invalid ThisOrThat gameData');
  }
  return gameData as ThisOrThatData & Record<string, unknown>;
}

export function asMoodDJChallengeData(
  gameData: Record<string, unknown>
): MoodDJChallengeData & Record<string, unknown> {
  if (!Array.isArray(gameData.history)) {
    throw new Error('Invalid MoodDJChallenge gameData');
  }
  return gameData as MoodDJChallengeData & Record<string, unknown>;
}
