/**
 * One Word Song Game Implementation
 *
 * User gives a word, the agent searches iTunes for a track with that word
 * in the title and plays a clip.
 *
 * @module services/games/music-games/one-word-song-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getDJStyle } from '../../dj-service.js';
import type { IGameImplementation } from '../game-engine.js';
import { isMusicAvailable, playGameTrack, searchSongWithWord } from '../game-music.js';
import type { GameResult, OneWordSongData } from '../types.js';
import {
  asOneWordSongData,
  pickRandomItem,
  pickStyleLine,
  toStateRecord,
} from './game-memory-ref.js';

const log = getLogger();

const ONE_WORD_HINTS = [
  "Try a common word like 'love', 'night', or 'dance'!",
  "Colors work great - 'blue', 'red', 'gold'...",
  "Emotions are good - 'happy', 'crazy', 'free'...",
  "Try 'fire', 'heart', 'rain', or 'sun'!",
];

export class OneWordSongGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;

  constructor(personaId: string) {
    this.djStyle = getDJStyle(personaId);
  }

  async initialize(): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const initialState: OneWordSongData = {
      currentWord: null,
      foundSong: null,
      usedWords: [],
      playedSongs: [],
    };

    return {
      initialState: toStateRecord(initialState),
      totalRounds: 10,
      welcomeMessage: this.getWelcomeMessage(),
    };
  }

  async evaluateAnswer(answer: string, gameData: Record<string, unknown>): Promise<GameResult> {
    const data = asOneWordSongData(gameData);
    const word = answer.toLowerCase().trim();

    if (data.usedWords.includes(word)) {
      return {
        correct: false,
        pointsEarned: 0,
        feedback: `We already did "${word}"! Try a different word.`,
        gameOver: false,
      };
    }

    log.info({ word }, '🎮 Searching for song with word');
    const result = await searchSongWithWord(word);

    if (result.found && result.track) {
      data.currentWord = word;
      data.foundSong = {
        name: result.track.name,
        artist: result.track.artist,
        previewUrl: result.track.previewUrl,
      };
      data.usedWords.push(word);
      data.playedSongs.push(result.track.name);

      if (result.track.previewUrl && isMusicAvailable()) {
        log.info({ song: result.track.name }, '🎮 Playing One Word Song result');
        await playGameTrack(result.track);
      }

      return {
        correct: true,
        pointsEarned: 10,
        feedback: this.getFoundFeedback(word, result.track),
        gameOver: false,
      };
    }

    return {
      correct: false,
      pointsEarned: 0,
      feedback: `Hmm, "${word}" is tough! I couldn't find a song with that. Try another word?`,
      gameOver: false,
    };
  }

  async setupNextRound(gameData: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = asOneWordSongData(gameData);
    return toStateRecord({
      ...data,
      currentWord: null,
      foundSong: null,
    });
  }

  getHint(): string | null {
    return pickRandomItem(ONE_WORD_HINTS);
  }

  async handleSkip(): Promise<GameResult> {
    return {
      correct: false,
      pointsEarned: 0,
      feedback: "Okay, give me another word whenever you're ready!",
      gameOver: false,
    };
  }

  private getWelcomeMessage(): string {
    return pickStyleLine(this.djStyle.style, {
      hype: [
        `<emotion value="happy"/><break time="100ms"/>One Word Song! Give me ANY word and I'll find a song with it. GO!`,
      ],
      chill: [
        `<break time="200ms"/>One Word Song. You say a word, I find a song with it. Simple. What's your word?`,
      ],
      warm: [
        `<break time="150ms"/>Let's play One Word Song! Give me any word and I'll find a song with it in the title. What word?`,
      ],
      playful: [
        `<emotion value="happy"/><break time="100ms"/>Ooh! One Word Song! Hit me with a word - ANY word - and I'll find you a song!`,
      ],
    });
  }

  private getFoundFeedback(word: string, song: { name: string; artist: string }): string {
    const line = pickStyleLine(this.djStyle.style, {
      hype: [`<emotion value="happy"/>"${word}"? Easy! Here's "${song.name}" by ${song.artist}!`],
      chill: [
        `<break time="100ms"/>"${word}", <break time="100ms"/>got one. "${song.name}" by ${song.artist}.`,
      ],
      warm: [
        `<break time="100ms"/>"${word}"! Nice choice. Here's "${song.name}" by ${song.artist}!`,
      ],
      playful: [`<emotion value="happy"/>"${word}"?! Oh I got you! "${song.name}"!`],
    });
    return `${line}\n\n🎵 Playing now! Give me another word when you're ready!`;
  }
}
