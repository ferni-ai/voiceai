/**
 * This or That music game implementation.
 *
 * @module services/games/music-games/this-or-that
 */

import { getLogger } from '../../../utils/safe-logger.js';
import type { IGameImplementation } from '../game-engine.js';
import type { GameResult, ThisOrThatData } from '../types.js';
import { getDJStyle } from '../../dj-service.js';
import {
  fadeOutGameTrack,
  isMusicAvailable,
  playGameTrack,
  searchSong,
  stopGameTrack,
  type GameTrack,
} from '../game-music.js';
import { asGameState, delayMs, pickStyleMessage, toGameState } from './shared.js';

const log = getLogger();

const FALLBACK_MATCHUPS = [
  { songA: 'Bohemian Rhapsody Queen', songB: 'Stairway to Heaven Led Zeppelin' },
  { songA: 'Billie Jean Michael Jackson', songB: 'Purple Rain Prince' },
  { songA: 'Smells Like Teen Spirit Nirvana', songB: 'Wonderwall Oasis' },
  { songA: 'Shape of You Ed Sheeran', songB: 'Blinding Lights Weeknd' },
  { songA: 'Rolling in the Deep Adele', songB: 'Someone Like You Adele' },
] as const;

export class ThisOrThatGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;
  private matchups: Array<{ songA: GameTrack; songB: GameTrack }> = [];
  private currentMatchupIndex = 0;

  constructor(personaId: string) {
    this.djStyle = getDJStyle(personaId);
  }

  async initialize(): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    log.info('🎮 Loading This or That matchups from iTunes');

    await FALLBACK_MATCHUPS.reduce(async (previous, fallback) => {
      await previous;
      const resultA = await searchSong(fallback.songA);
      const resultB = await searchSong(fallback.songB);
      if (resultA.found && resultA.track && resultB.found && resultB.track) {
        this.matchups.push({ songA: resultA.track, songB: resultB.track });
      }
      await delayMs(100);
    }, Promise.resolve());

    log.info({ count: this.matchups.length }, '🎮 Loaded This or That matchups');

    const firstMatchup = this.matchups.at(0);
    const initialState: ThisOrThatData = {
      songA: firstMatchup
        ? {
            name: firstMatchup.songA.name,
            artist: firstMatchup.songA.artist,
            previewUrl: firstMatchup.songA.previewUrl,
          }
        : null,
      songB: firstMatchup
        ? {
            name: firstMatchup.songB.name,
            artist: firstMatchup.songB.artist,
            previewUrl: firstMatchup.songB.previewUrl,
          }
        : null,
      choices: [],
    };

    return {
      initialState: toGameState(initialState),
      totalRounds: this.matchups.length || 5,
      welcomeMessage: await this.getWelcomeMessage(firstMatchup),
    };
  }

  async evaluateAnswer(
    answer: string,
    gameData: Record<string, unknown>,
    round: number
  ): Promise<GameResult> {
    await Promise.resolve();
    const data = asGameState<ThisOrThatData>(gameData);
    const choice = answer.toLowerCase().trim();
    stopGameTrack();

    let chosen: 'A' | 'B';
    if (
      choice.includes('a') ||
      choice.includes('first') ||
      (data.songA !== null && choice.includes(data.songA.name.toLowerCase()))
    ) {
      chosen = 'A';
    } else if (
      choice.includes('b') ||
      choice.includes('second') ||
      (data.songB !== null && choice.includes(data.songB.name.toLowerCase()))
    ) {
      chosen = 'B';
    } else {
      return {
        correct: false,
        pointsEarned: 0,
        feedback: 'Just say A or B! Or the song name. Which one do you prefer?',
        gameOver: false,
      };
    }

    const songA = data.songA ?? { name: 'Option A', artist: '' };
    const songB = data.songB ?? { name: 'Option B', artist: '' };
    data.choices.push({ chosen, songA: songA.name, songB: songB.name });

    const chosenSong = chosen === 'A' ? songA : songB;
    return {
      correct: true,
      pointsEarned: 10,
      feedback: this.getChoiceFeedback(chosenSong),
      gameOver: round >= this.matchups.length,
    };
  }

  async setupNextRound(gameData: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = asGameState<ThisOrThatData>(gameData);
    this.currentMatchupIndex++;

    const nextMatchup = this.matchups.at(this.currentMatchupIndex);
    if (!nextMatchup) return toGameState(data);

    await this.playBothSongs(nextMatchup);
    log.debug('🎮 Playing This or That matchup');

    const newData: ThisOrThatData = {
      ...data,
      songA: {
        name: nextMatchup.songA.name,
        artist: nextMatchup.songA.artist,
        previewUrl: nextMatchup.songA.previewUrl,
      },
      songB: {
        name: nextMatchup.songB.name,
        artist: nextMatchup.songB.artist,
        previewUrl: nextMatchup.songB.previewUrl,
      },
    };
    return toGameState(newData);
  }

  getHint(): string | null {
    return "Go with your gut! There's no wrong answer here.";
  }

  async handleSkip(): Promise<GameResult> {
    await Promise.resolve();
    stopGameTrack();
    return {
      correct: false,
      pointsEarned: 0,
      feedback: "Can't decide? That's fair - they're both great! Just pick one though!",
      gameOver: false,
    };
  }

  private async getWelcomeMessage(firstMatchup?: {
    songA: GameTrack;
    songB: GameTrack;
  }): Promise<string> {
    let message = `<break time="150ms"/>This or That! I'll play two songs, you pick your favorite. Simple!\n\n`;

    if (firstMatchup) {
      message +=
        `First matchup:\n` +
        `A) "${firstMatchup.songA.name}" by ${firstMatchup.songA.artist}\n` +
        `B) "${firstMatchup.songB.name}" by ${firstMatchup.songB.artist}\n\n`;

      if (isMusicAvailable()) {
        await this.playBothSongs(firstMatchup);
      }
      message += `Which one?`;
    }
    return message;
  }

  private async playBothSongs(matchup: { songA: GameTrack; songB: GameTrack }): Promise<void> {
    if (matchup.songA.previewUrl && isMusicAvailable()) {
      await playGameTrack(matchup.songA);
      await delayMs(8000);
      await fadeOutGameTrack(500);
      if (matchup.songB.previewUrl) {
        await playGameTrack(matchup.songB);
      }
    }
  }

  private getChoiceFeedback(song: { name: string; artist: string }): string {
    const feedbacks: Record<string, readonly string[]> = {
      hype: [`<emotion value="happy"/>"${song.name}"! Good taste!`],
      chill: [`<break time="100ms"/>"${song.name}". Solid pick.`],
      warm: [`<break time="100ms"/>"${song.name}" - nice choice!`],
      playful: [`<emotion value="happy"/>Ooh "${song.name}"! I respect it!`],
    };
    return `${pickStyleMessage(feedbacks, this.djStyle.style)}\n\n🎵 Next matchup coming up!`;
  }
}
