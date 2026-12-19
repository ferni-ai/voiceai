/**
 * Name That Tune music game implementation.
 *
 * @module services/games/music-games/name-that-tune
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { IGameImplementation } from '../game-engine.js';
import type { GameResult, NameThatTuneData } from '../types.js';
import { getDJStyle } from '../../dj-service.js';
import {
  fadeOutGameTrack,
  getRandomGameSongs,
  isMusicAvailable,
  playGameTrack,
  stopGameTrack,
  type GameTrack,
} from '../game-music.js';
import { getMusicalDNAMessage, getSongSelectionContext } from '../game-intelligence.js';
import {
  buildCorrectFeedback,
  buildWelcomeIntro,
  buildWrongFeedback,
  decorateWelcomeWithMemory,
  ENCOURAGEMENTS,
} from './name-that-tune-copy.js';
import { asGameState, getSharedGameMemory, pickRandom, toGameState } from './shared.js';

const log = getLogger();

export class NameThatTuneGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;
  private songBank: GameTrack[] = [];
  private currentSongIndex = 0;
  private correctInARow = 0;
  private wrongInARow = 0;

  constructor(personaId: string) {
    this.djStyle = getDJStyle(personaId);
  }

  async initialize(config?: Record<string, unknown>): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const rounds = typeof config?.rounds === 'number' && config.rounds > 0 ? config.rounds : 5;
    const memory = getSharedGameMemory();
    if (memory) {
      const selectionContext = getSongSelectionContext(memory);
      log.debug({ context: selectionContext }, '🧠 Got song selection context');
    }

    log.info({ rounds }, '🎮 Loading Name That Tune songs from iTunes');
    this.songBank = await getRandomGameSongs(rounds + 3);

    if (this.songBank.length === 0) {
      log.warn('🎮 No songs loaded, game may not work properly');
    } else {
      log.info({ count: this.songBank.length }, '🎮 Songs loaded for Name That Tune');
    }

    const firstSong = this.songBank[0] ?? {
      name: 'Bohemian Rhapsody',
      artist: 'Queen',
      previewUrl: '',
    };
    this.currentSongIndex = 0;
    this.correctInARow = 0;
    this.wrongInARow = 0;

    const initialState: NameThatTuneData = {
      currentSong: {
        name: firstSong.name,
        artist: firstSong.artist,
        previewUrl: firstSong.previewUrl,
      },
      acceptableAnswers: this.getAcceptableAnswers(firstSong),
      hintsUsed: 0,
      timeLimit: 30,
      playedSongs: [firstSong.name],
    };

    const welcomeMessage = await this.getWelcomeMessage(rounds, firstSong);
    return { initialState: toGameState(initialState), totalRounds: rounds, welcomeMessage };
  }

  async evaluateAnswer(
    answer: string,
    gameData: Record<string, unknown>,
    round: number
  ): Promise<GameResult> {
    const data = asGameState<NameThatTuneData>(gameData);
    const normalized = answer.toLowerCase().trim();
    const song = data.currentSong ?? { name: 'Unknown', artist: 'Unknown' };

    await fadeOutGameTrack(1500);

    const isCorrect = data.acceptableAnswers.some((acceptable) =>
      normalized.includes(acceptable.toLowerCase())
    );

    if (isCorrect) {
      return this.handleCorrectAnswer(song, data.hintsUsed, round);
    }

    return this.handleWrongAnswer(song);
  }

  private handleCorrectAnswer(
    song: { name: string; artist: string },
    hintsUsed: number,
    round: number
  ): GameResult {
    this.correctInARow++;
    this.wrongInARow = 0;

    const points = Math.max(100 - hintsUsed * 25, 25);
    let feedback = buildCorrectFeedback(this.djStyle.style, song);

    if (this.correctInARow === 3) {
      feedback = `🔥 Three in a row! ${feedback}`;
    } else if (this.correctInARow === 5) {
      feedback = `🔥🔥 FIVE IN A ROW! You're on fire! ${feedback}`;
    } else if (this.correctInARow >= 7) {
      feedback = `🔥🔥🔥 ${this.correctInARow} streak! Are you a DJ?! ${feedback}`;
    }

    const memory = getSharedGameMemory();
    if (memory && round >= 3 && Math.random() < 0.15) {
      const dnaMessage = getMusicalDNAMessage(memory);
      if (dnaMessage) feedback = `${feedback}\n\n💭 ${dnaMessage}`;
    }

    return { correct: true, pointsEarned: points, feedback, gameOver: false };
  }

  private handleWrongAnswer(song: { name: string; artist: string }): GameResult {
    this.wrongInARow++;
    this.correctInARow = 0;

    let feedback = buildWrongFeedback(this.djStyle.style, song);
    if (this.wrongInARow >= 3) {
      feedback = `${feedback}\n\n${pickRandom(ENCOURAGEMENTS)}`;
    }

    return {
      correct: false,
      pointsEarned: 0,
      feedback,
      correctAnswer: `${song.name} by ${song.artist}`,
      gameOver: false,
    };
  }

  async setupNextRound(gameData: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = asGameState<NameThatTuneData>(gameData);
    this.currentSongIndex++;
    const nextSong = this.songBank[this.currentSongIndex] ?? this.songBank[0];

    if (nextSong.previewUrl && isMusicAvailable()) {
      log.info({ song: nextSong.name }, '🎮 Playing next Name That Tune song');
      await playGameTrack(nextSong);
    }

    const newData: NameThatTuneData = {
      ...data,
      currentSong: {
        name: nextSong.name,
        artist: nextSong.artist,
        previewUrl: nextSong.previewUrl,
      },
      acceptableAnswers: this.getAcceptableAnswers(nextSong),
      hintsUsed: 0,
      playedSongs: [...data.playedSongs, nextSong.name],
    };
    return toGameState(newData);
  }

  getHint(gameData: Record<string, unknown>): string | null {
    const data = asGameState<NameThatTuneData>(gameData);
    const currentSong = this.songBank[this.currentSongIndex];

    if (data.hintsUsed === 0) {
      data.hintsUsed++;
      const decade = currentSong?.decade ?? '2010s';
      return `Here's a hint: It's from the ${decade}!`;
    }
    if (data.hintsUsed === 1) {
      data.hintsUsed++;
      const firstLetter = data.currentSong?.artist[0] ?? '?';
      return `Another hint: The artist's name starts with "${firstLetter}"!`;
    }
    return 'No more hints! Take your best guess!';
  }

  async handleSkip(gameData: Record<string, unknown>): Promise<GameResult> {
    await Promise.resolve();
    const data = asGameState<NameThatTuneData>(gameData);
    const song = data.currentSong ?? { name: 'Unknown', artist: 'Unknown' };
    stopGameTrack();

    return {
      correct: false,
      pointsEarned: 0,
      feedback: `The answer was "${song.name}" by ${song.artist}. On to the next one!`,
      correctAnswer: `${song.name} by ${song.artist}`,
      gameOver: false,
    };
  }

  private getAcceptableAnswers(song: { name: string; artist: string }): string[] {
    return [
      song.name,
      song.artist,
      song.name.replace(/['']/g, ''),
      song.artist.replace(/['']/g, ''),
      song.artist.replace(/^The\s+/i, ''),
    ].filter(Boolean);
  }

  private async getWelcomeMessage(rounds: number, firstSong: GameTrack): Promise<string> {
    let message = decorateWelcomeWithMemory(buildWelcomeIntro(this.djStyle.style, rounds));

    if (firstSong.previewUrl && isMusicAvailable()) {
      log.info({ song: firstSong.name }, '🎮 Playing first Name That Tune song');
      await playGameTrack(firstSong);
      message += `\n\n🎵 Listen up! What song is this?`;
    } else {
      message += `\n\n🎵 Here comes the first song! What is it?`;
    }
    return message;
  }
}
