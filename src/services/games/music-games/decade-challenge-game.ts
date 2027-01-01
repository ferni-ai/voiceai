/**
 * Decade Challenge voice game implementation.
 *
 * @module services/games/music-games/decade-challenge-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { IGameImplementation } from '../game-engine.js';
import { getSongSelectionContext, type SongSelectionContext } from '../game-intelligence.js';
import { fadeOutGameTrack, playGameTrack, searchSong, stopGameTrack } from '../game-music.js';
import type { DecadeChallengeData, GameResult } from '../types.js';
import { DECADES, DECADE_SONGS, type DecadeSong } from './decade-catalog.js';
import {
  getGameMemoryForNewGames,
  getRandomPhrase,
  isDecadeClose,
  parseDecadeFromInput,
  shuffleArray,
} from './shared.js';

const log = getLogger();

function selectBalancedSongs(count: number): DecadeSong[] {
  const shuffled = shuffleArray(DECADE_SONGS);
  const selected: DecadeSong[] = [];
  const usedDecades = new Set<string>();

  for (const song of shuffled) {
    if (selected.length >= count) break;
    if (!usedDecades.has(song.decade)) {
      selected.push(song);
      usedDecades.add(song.decade);
    }
  }

  for (const song of shuffled) {
    if (selected.length >= count) break;
    if (!selected.includes(song)) selected.push(song);
  }

  return shuffleArray(selected);
}

export class DecadeChallengeGame implements IGameImplementation {
  private songs: DecadeSong[] = [];
  private currentSongIndex = 0;
  private selectionContext: SongSelectionContext | null = null;
  private correctInARow = 0;

  async initialize(config?: Record<string, unknown>): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const rounds = typeof config?.rounds === 'number' && config.rounds > 0 ? config.rounds : 5;
    const sharedGameMemory = getGameMemoryForNewGames();
    if (sharedGameMemory) {
      this.selectionContext = getSongSelectionContext(sharedGameMemory);
      log.debug({ context: this.selectionContext }, '🕰️ Decade Challenge - got selection context');
    }

    this.songs = selectBalancedSongs(rounds);
    this.currentSongIndex = 0;
    this.correctInARow = 0;

    await this.loadPreviewUrls();
    const firstSong = this.songs[0];

    const initialState: DecadeChallengeData = {
      currentSong: {
        name: firstSong.name,
        artist: firstSong.artist,
        previewUrl: firstSong.previewUrl ?? '',
        releaseYear: firstSong.releaseYear,
        decade: firstSong.decade,
      },
      playedSongs: [],
    };

    if (firstSong.previewUrl !== undefined && firstSong.previewUrl.length > 0) {
      await playGameTrack({
        name: firstSong.name,
        artist: firstSong.artist,
        previewUrl: firstSong.previewUrl,
      });
    }

    const welcomeMessage =
      `${getRandomPhrase('gameStart')} 🕰️ Time for the Decade Challenge! ` +
      `I'll play you a song, and you guess what decade it's from. ` +
      `Your options are: ${DECADES.join(', ')}. ` +
      `Here's your first song - what decade is this from?`;

    log.info({ rounds }, '🕰️ Decade Challenge initialized');
    return {
      initialState: initialState as unknown as Record<string, unknown>,
      totalRounds: rounds,
      welcomeMessage,
    };
  }

  async evaluateAnswer(
    answer: string,
    _gameData: Record<string, unknown>,
    _round: number
  ): Promise<GameResult> {
    await fadeOutGameTrack();

    if (this.currentSongIndex >= this.songs.length) {
      return {
        correct: false,
        pointsEarned: 0,
        feedback: 'Game data error - no song found',
        gameOver: true,
        finalScore: 0,
      };
    }
    const currentSong = this.songs[this.currentSongIndex];

    const guessedDecade = parseDecadeFromInput(answer);
    const correctDecade = currentSong.decade;
    const isCorrect = guessedDecade === correctDecade;
    const isClose = isDecadeClose(guessedDecade, correctDecade);

    let pointsEarned = 0;
    let feedback: string;
    if (isCorrect) {
      this.correctInARow++;
      pointsEarned = 100 + this.correctInARow * 10;
      const base = `${getRandomPhrase('celebration')} "${currentSong.name}" by ${currentSong.artist} was released in ${currentSong.releaseYear}!`;
      feedback = this.correctInARow >= 3 ? `🔥 ${this.correctInARow} in a row! ${base}` : base;
    } else if (isClose) {
      this.correctInARow = 0;
      pointsEarned = 25;
      feedback = `Close! "${currentSong.name}" was actually from ${currentSong.releaseYear} (${correctDecade}). You guessed ${guessedDecade ?? 'unknown'} - only one decade off!`;
    } else {
      this.correctInARow = 0;
      feedback = `${getRandomPhrase('encouragement')} That was "${currentSong.name}" by ${currentSong.artist}, released in ${currentSong.releaseYear} - so it's ${correctDecade}, not ${guessedDecade ?? 'unknown'}!`;
    }

    this.currentSongIndex++;
    return {
      correct: isCorrect,
      pointsEarned,
      feedback,
      gameOver: this.currentSongIndex >= this.songs.length,
      correctAnswer: correctDecade,
    };
  }

  async setupNextRound(
    gameData: Record<string, unknown>,
    _nextRound: number
  ): Promise<Record<string, unknown>> {
    if (this.currentSongIndex >= this.songs.length) return gameData;

    const nextSong = this.songs[this.currentSongIndex];
    const data = gameData as unknown as DecadeChallengeData;
    const nextState: DecadeChallengeData = {
      currentSong: {
        name: nextSong.name,
        artist: nextSong.artist,
        previewUrl: nextSong.previewUrl ?? '',
        releaseYear: nextSong.releaseYear,
        decade: nextSong.decade,
      },
      playedSongs: [...(Array.isArray(data.playedSongs) ? data.playedSongs : [])],
    };

    if (nextSong.previewUrl !== undefined && nextSong.previewUrl.length > 0) {
      await playGameTrack({
        name: nextSong.name,
        artist: nextSong.artist,
        previewUrl: nextSong.previewUrl,
      });
    }

    return nextState as unknown as Record<string, unknown>;
  }

  getHint(_gameData: Record<string, unknown>): string | null {
    if (this.currentSongIndex >= this.songs.length) return null;
    const currentSong = this.songs[this.currentSongIndex];
    const hints = [
      `This artist was huge in the ${currentSong.decade}`,
      `Think about what music sounded like around ${currentSong.releaseYear}`,
      `The answer is ${currentSong.decade.slice(0, 3)}_ something...`,
    ];
    return hints[Math.floor(Math.random() * hints.length)];
  }

  async handleSkip(_gameData: Record<string, unknown>): Promise<GameResult> {
    stopGameTrack();
    const hasCurrent = this.currentSongIndex < this.songs.length;
    const currentSong = hasCurrent ? this.songs[this.currentSongIndex] : undefined;
    this.currentSongIndex++;
    this.correctInARow = 0;

    const res = await Promise.resolve({
      correct: false,
      pointsEarned: 0,
      feedback:
        currentSong !== undefined
          ? `That was "${currentSong.name}" from ${currentSong.releaseYear} (${currentSong.decade}).`
          : 'Skipped!',
      gameOver: this.currentSongIndex >= this.songs.length,
      correctAnswer: currentSong?.decade,
    });
    return res;
  }

  private async loadPreviewUrls(): Promise<void> {
    const updated = await Promise.all(
      this.songs.map(async (song): Promise<DecadeSong> => {
        try {
          const result = await searchSong(song.searchTerm);
          if (result.found && result.track) {
            return { ...song, previewUrl: result.track.previewUrl };
          }
        } catch (error) {
          log.warn({ song: song.name, error }, '🕰️ Failed to get preview URL');
        }
        return song;
      })
    );
    this.songs = updated;
  }
}
