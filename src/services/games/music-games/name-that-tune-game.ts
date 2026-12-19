/**
 * Name That Tune Game Implementation
 *
 * Plays clips from iTunes, tracks streaks and musical DNA insights, and
 * scores user guesses across rounds.
 *
 * @module services/games/music-games/name-that-tune-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getDJStyle } from '../../dj-service.js';
import type { IGameImplementation } from '../game-engine.js';
import {
  getMusicalDNAMessage,
  getSongSelectionContext,
  type SongSelectionContext,
} from '../game-intelligence.js';
import {
  fadeOutGameTrack,
  getRandomGameSongs,
  isMusicAvailable,
  playGameTrack,
  stopGameTrack,
  type GameTrack,
} from '../game-music.js';
import type { GameResult, NameThatTuneData } from '../types.js';
import {
  asNameThatTuneData,
  getSharedGameMemory,
  pickRandomItem,
  toStateRecord,
} from './game-memory-ref.js';
import {
  ENCOURAGEMENTS,
  formatNameThatTuneCorrectFeedback,
  formatNameThatTuneIntro,
  formatNameThatTuneWrongFeedback,
} from './name-that-tune-copy.js';

const log = getLogger();

export class NameThatTuneGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;
  private songBank: GameTrack[] = [];
  private currentSongIndex = 0;
  private selectionContext: SongSelectionContext | null = null;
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
    const rounds = (config?.rounds as number) || 5;
    const sharedGameMemory = getSharedGameMemory();

    if (sharedGameMemory) {
      this.selectionContext = getSongSelectionContext(sharedGameMemory);
      log.debug({ context: this.selectionContext }, '🧠 Got song selection context');
    }

    log.info({ rounds }, '🎮 Loading Name That Tune songs from iTunes...');
    this.songBank = await getRandomGameSongs(rounds + 3);

    if (this.songBank.length === 0) {
      log.warn('🎮 No songs loaded, game may not work properly');
    } else {
      log.info({ count: this.songBank.length }, '🎮 Songs loaded for Name That Tune');
    }

    const firstSong = this.songBank[0] || {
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

    return {
      initialState: toStateRecord(initialState),
      totalRounds: rounds,
      welcomeMessage,
    };
  }

  async evaluateAnswer(
    answer: string,
    gameData: Record<string, unknown>,
    round: number
  ): Promise<GameResult> {
    const data = asNameThatTuneData(gameData);
    const normalized = answer.toLowerCase().trim();
    const sharedGameMemory = getSharedGameMemory();

    await fadeOutGameTrack(1500);

    const isCorrect = data.acceptableAnswers.some((acceptable) =>
      normalized.includes(acceptable.toLowerCase())
    );

    if (isCorrect) {
      this.correctInARow++;
      this.wrongInARow = 0;

      const points = Math.max(100 - data.hintsUsed * 25, 25);
      let feedback = this.getCorrectFeedback(data.currentSong!);

      if (this.correctInARow === 3) {
        feedback = `🔥 Three in a row! ${feedback}`;
      } else if (this.correctInARow === 5) {
        feedback = `🔥🔥 FIVE IN A ROW! You're on fire! ${feedback}`;
      } else if (this.correctInARow >= 7) {
        feedback = `🔥🔥🔥 ${this.correctInARow} streak! Are you a DJ?! ${feedback}`;
      }

      if (sharedGameMemory && round >= 3 && Math.random() < 0.15) {
        const dnaMessage = getMusicalDNAMessage(sharedGameMemory);
        if (dnaMessage) {
          feedback = `${feedback}\n\n💭 ${dnaMessage}`;
        }
      }

      return { correct: true, pointsEarned: points, feedback, gameOver: false };
    }

    this.wrongInARow++;
    this.correctInARow = 0;

    let feedback = this.getWrongFeedback(data.currentSong!);
    if (this.wrongInARow >= 3) {
      feedback = `${feedback}\n\n${pickRandomItem(ENCOURAGEMENTS)}`;
    }

    return {
      correct: false,
      pointsEarned: 0,
      feedback,
      correctAnswer: `${data.currentSong!.name} by ${data.currentSong!.artist}`,
      gameOver: false,
    };
  }

  async setupNextRound(gameData: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = asNameThatTuneData(gameData);
    this.currentSongIndex++;
    const nextSong = this.songBank[this.currentSongIndex] || this.songBank[0];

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

    return toStateRecord(newData);
  }

  getHint(gameData: Record<string, unknown>): string | null {
    const data = asNameThatTuneData(gameData);
    const currentSong = this.songBank[this.currentSongIndex];

    if (data.hintsUsed === 0) {
      data.hintsUsed++;
      const decade = currentSong?.decade || '2010s';
      return `Here's a hint: It's from the ${decade}!`;
    }
    if (data.hintsUsed === 1) {
      data.hintsUsed++;
      const firstLetter = data.currentSong!.artist[0];
      return `Another hint: The artist's name starts with "${firstLetter}"!`;
    }

    return 'No more hints! Take your best guess!';
  }

  async handleSkip(gameData: Record<string, unknown>): Promise<GameResult> {
    const data = asNameThatTuneData(gameData);
    stopGameTrack();

    return {
      correct: false,
      pointsEarned: 0,
      feedback: `The answer was "${data.currentSong!.name}" by ${data.currentSong!.artist}. On to the next one!`,
      correctAnswer: `${data.currentSong!.name} by ${data.currentSong!.artist}`,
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
    let message = formatNameThatTuneIntro(this.djStyle.style, rounds);

    const sharedGameMemory = getSharedGameMemory();
    if (sharedGameMemory) {
      const stats = sharedGameMemory.gameStats['name-that-tune'];
      if (stats && stats.gamesPlayed > 0) {
        const memoryPhrases = [
          `We've played ${stats.gamesPlayed} times! Your high score is ${stats.highScore}. Let's beat it!`,
          `I remember you! Your best game was ${stats.highScore} points. Ready to go higher?`,
          `Your fastest guess last time was impressive. Let's see if you can beat it!`,
        ];
        const streak = sharedGameMemory.currentStreak || 0;
        if (streak >= 3) {
          message = `🔥 You were on a ${streak} streak last time! ${message}`;
        } else {
          message = `${pickRandomItem(memoryPhrases)}\n\n${message}`;
        }
      }

      if (stats && stats.gamesPlayed >= 5) {
        const dnaMessage = getMusicalDNAMessage(sharedGameMemory);
        if (dnaMessage && Math.random() < 0.3) {
          message = `${message}\n\n💭 Quick note: ${dnaMessage}`;
        }
      }
    }

    if (firstSong.previewUrl && isMusicAvailable()) {
      log.info({ song: firstSong.name }, '🎮 Playing first Name That Tune song');
      await playGameTrack(firstSong);
      message += `\n\n🎵 Listen up! What song is this?`;
    } else {
      message += `\n\n🎵 Here comes the first song! What is it?`;
    }

    return message;
  }

  private getCorrectFeedback(song: { name: string; artist: string }): string {
    return formatNameThatTuneCorrectFeedback(this.djStyle.style, song);
  }

  private getWrongFeedback(song: { name: string; artist: string }): string {
    return formatNameThatTuneWrongFeedback(this.djStyle.style, song);
  }
}
