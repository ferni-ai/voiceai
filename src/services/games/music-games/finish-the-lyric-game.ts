/**
 * Finish the Lyric voice game implementation.
 *
 * @module services/games/music-games/finish-the-lyric-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { IGameImplementation } from '../game-engine.js';
import { getSongSelectionContext, type SongSelectionContext } from '../game-intelligence.js';
import type { FinishTheLyricData, GameResult } from '../types.js';
import { LYRIC_DATABASE, type LyricChallenge } from './lyric-catalog.js';
import {
  fuzzyMatchLyric,
  getGameMemoryForNewGames,
  getRandomPhrase,
  shuffleArray,
} from './shared.js';

const log = getLogger();

function buildChallengeState(challenge: LyricChallenge): FinishTheLyricData {
  return {
    lyricPrompt: challenge.prompt,
    expectedCompletion: challenge.completion,
    fullLyric: challenge.fullLyric,
    song: { name: challenge.songName, artist: challenge.artistName },
    hintsUsed: 0,
  };
}

export class FinishTheLyricGame implements IGameImplementation {
  private challenges: LyricChallenge[] = [];
  private currentChallengeIndex = 0;
  private hintsUsed = 0;
  private selectionContext: SongSelectionContext | null = null;
  private correctInARow = 0;

  async initialize(config?: Record<string, unknown>): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const rounds = typeof config?.rounds === 'number' && config.rounds > 0 ? config.rounds : 5;
    const difficulty = (config?.difficulty as 'easy' | 'medium' | 'hard' | undefined) ?? 'medium';

    const sharedGameMemory = getGameMemoryForNewGames();
    if (sharedGameMemory) {
      this.selectionContext = getSongSelectionContext(sharedGameMemory);
      log.debug({ context: this.selectionContext }, '🧠 Finish the Lyric - got selection context');
    }

    const available = LYRIC_DATABASE.filter((c) => {
      if (difficulty === 'easy') return c.difficulty === 'easy';
      if (difficulty === 'medium') return c.difficulty === 'easy' || c.difficulty === 'medium';
      return true;
    });

    this.challenges = shuffleArray(available).slice(0, rounds);
    this.currentChallengeIndex = 0;
    this.hintsUsed = 0;
    this.correctInARow = 0;

    if (this.challenges.length === 0) {
      log.warn('🎤 No lyric challenges available');
      this.challenges = LYRIC_DATABASE.slice(0, rounds);
    }

    const firstChallenge = this.challenges[0];
    const initialState = buildChallengeState(firstChallenge);
    const welcomeMessage =
      `${getRandomPhrase('gameStart')} 🎤 Let's play Finish the Lyric! ` +
      `I'll give you a famous song lyric, and you complete it. ` +
      `Here's your first one: "${firstChallenge.prompt}"... what comes next?`;

    log.info({ rounds, difficulty }, '🎤 Finish the Lyric initialized');

    const initResult = await Promise.resolve({
      initialState: initialState as unknown as Record<string, unknown>,
      totalRounds: rounds,
      welcomeMessage,
    });
    return initResult;
  }

  async evaluateAnswer(
    answer: string,
    _gameData: Record<string, unknown>,
    _round: number
  ): Promise<GameResult> {
    if (this.currentChallengeIndex >= this.challenges.length) {
      const errRes = await Promise.resolve({
        correct: false,
        pointsEarned: 0,
        feedback: 'Game data error - no challenge found',
        gameOver: true,
        finalScore: 0,
      });
      return errRes;
    }
    const currentChallenge = this.challenges[this.currentChallengeIndex];

    const normalizedInput = answer.toLowerCase().trim();
    const normalizedExpected = currentChallenge.completion.toLowerCase().trim();
    const isCorrect =
      normalizedInput === normalizedExpected ||
      normalizedInput.includes(normalizedExpected) ||
      fuzzyMatchLyric(normalizedInput, normalizedExpected);

    let pointsEarned = 0;
    let feedback: string;
    if (isCorrect) {
      this.correctInARow++;
      pointsEarned = 100 + (this.hintsUsed === 0 ? 50 : 0) + this.correctInARow * 10;
      const baseFeedback = `${getRandomPhrase('celebration')} "${currentChallenge.fullLyric}" - ${currentChallenge.songName} by ${currentChallenge.artistName}!`;
      feedback =
        this.correctInARow >= 3
          ? `🔥 ${this.correctInARow} in a row! ${baseFeedback}`
          : baseFeedback;
    } else {
      this.correctInARow = 0;
      feedback = `${getRandomPhrase('encouragement')} The answer was "${currentChallenge.completion}" - "${currentChallenge.fullLyric}" from ${currentChallenge.songName} by ${currentChallenge.artistName}.`;
    }

    this.currentChallengeIndex++;
    this.hintsUsed = 0;

    const evalResult = await Promise.resolve({
      correct: isCorrect,
      pointsEarned,
      feedback,
      gameOver: this.currentChallengeIndex >= this.challenges.length,
    });
    return evalResult;
  }

  async setupNextRound(
    gameData: Record<string, unknown>,
    _nextRound: number
  ): Promise<Record<string, unknown>> {
    if (this.currentChallengeIndex >= this.challenges.length) {
      const unchanged = await Promise.resolve(gameData);
      return unchanged;
    }
    const nextState = buildChallengeState(this.challenges[this.currentChallengeIndex]);
    const wrapped = await Promise.resolve(nextState as unknown as Record<string, unknown>);
    return wrapped;
  }

  getHint(_gameData: Record<string, unknown>): string | null {
    if (this.currentChallengeIndex >= this.challenges.length) return null;
    const currentChallenge = this.challenges[this.currentChallengeIndex];

    if (this.hintsUsed >= currentChallenge.hints.length) {
      return `Final hint: The answer starts with "${currentChallenge.completion[0].toUpperCase()}"`;
    }

    const hint = currentChallenge.hints[this.hintsUsed];
    this.hintsUsed++;
    return `Hint ${this.hintsUsed}: ${hint}`;
  }

  async handleSkip(_gameData: Record<string, unknown>): Promise<GameResult> {
    const hasCurrent = this.currentChallengeIndex < this.challenges.length;
    const currentChallenge = hasCurrent ? this.challenges[this.currentChallengeIndex] : undefined;
    this.currentChallengeIndex++;
    this.hintsUsed = 0;
    this.correctInARow = 0;

    const skipResult = await Promise.resolve({
      correct: false,
      pointsEarned: 0,
      feedback:
        currentChallenge !== undefined
          ? `The answer was "${currentChallenge.completion}" from ${currentChallenge.songName}.`
          : 'Skipped!',
      gameOver: this.currentChallengeIndex >= this.challenges.length,
      correctAnswer: currentChallenge?.completion,
    });
    return skipResult;
  }
}
