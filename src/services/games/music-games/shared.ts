/**
 * Shared helpers, memory reference, and text/decade matchers for music games.
 *
 * @module services/games/music-games/shared
 */

import type { GameMemory } from '../../../types/user-profile.js';
import { DECADES } from './decade-catalog.js';

let sharedGameMemory: GameMemory | null = null;

export function setGameMemoryForNewGames(memory: GameMemory | null): void {
  sharedGameMemory = memory;
}

export function getGameMemoryForNewGames(): GameMemory | null {
  return sharedGameMemory;
}

const PERSONA_PHRASES = {
  celebration: ['Yes! 🎉', 'Nailed it! 🎵', 'Perfect! 🎤', 'You got it! 🔥', 'Spot on! ✨'],
  encouragement: [
    "Good try! Let's keep going.",
    "That's okay, next one!",
    "Close! Let's try another.",
    'No worries, moving on!',
  ],
  gameStart: ["Let's do this!", 'Game time!', 'Ready to play?', 'Here we go!'],
};

export function getRandomPhrase(type: keyof typeof PERSONA_PHRASES): string {
  const phrases = PERSONA_PHRASES[type];
  return phrases[Math.floor(Math.random() * phrases.length)];
}

export function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function levenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      matrix[i][j] =
        b.charAt(i - 1) === a.charAt(j - 1)
          ? matrix[i - 1][j - 1]
          : Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
    }
  }

  return matrix[b.length][a.length];
}

export function fuzzyMatchLyric(input: string, expected: string): boolean {
  if (input.length < 2 || expected.length < 2) return false;
  const cleanInput = input.replace(/[^a-z0-9]/g, '');
  const cleanExpected = expected.replace(/[^a-z0-9]/g, '');
  if (cleanInput === cleanExpected) return true;
  if (cleanInput.includes(cleanExpected) || cleanExpected.includes(cleanInput)) return true;
  return (
    levenshteinDistance(cleanInput, cleanExpected) <=
    Math.max(1, Math.floor(cleanExpected.length / 4))
  );
}

const DECADE_WORD_MAP: Record<string, string> = {
  sixties: '1960s',
  sixty: '1960s',
  seventies: '1970s',
  seventy: '1970s',
  eighties: '1980s',
  eighty: '1980s',
  nineties: '1990s',
  ninety: '1990s',
  twothousands: '2000s',
  twothousand: '2000s',
  zeroes: '2000s',
  aughts: '2000s',
  tens: '2010s',
  twenty: '2010s',
};

export function parseDecadeFromInput(input: string): string | null {
  const normalized = input.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const decade of DECADES) {
    if (normalized.includes(decade.replace('s', ''))) return decade;
  }
  for (const [word, decade] of Object.entries(DECADE_WORD_MAP)) {
    if (normalized.includes(word)) return decade;
  }
  return null;
}

export function isDecadeClose(guessed: string | null, correct: string): boolean {
  if (guessed === null) return false;
  const guessedNum = parseInt(guessed.replace('s', ''), 10);
  const correctNum = parseInt(correct.replace('s', ''), 10);
  return Math.abs(guessedNum - correctNum) === 10;
}
