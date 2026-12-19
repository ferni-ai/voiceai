/**
 * Desert Island Discs Game Implementation
 *
 * Conversational activity where the user chooses 5 essential tracks for a
 * desert island, playing clips along the way and saving picks to memory.
 *
 * @module services/games/music-games/desert-island-discs-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getDJStyle } from '../../dj-service.js';
import type { IGameImplementation } from '../game-engine.js';
import { isMusicAvailable, playGameTrack, searchSong, stopGameTrack } from '../game-music.js';
import type { DesertIslandDiscsData, GameResult } from '../types.js';
import {
  asDesertIslandDiscsData,
  getSharedGameMemory,
  pickRandomItem,
  pickStyleLine,
  toStateRecord,
} from './game-memory-ref.js';

const log = getLogger();

const DESERT_ISLAND_PROMPTS = [
  'If you could only listen to 5 songs for the rest of your life on a desert island, what would they be?',
  "What's your first pick? A song that you could listen to forever?",
  "What's your second song? Maybe something that means a lot to you?",
  "Third song - what's a track that never gets old for you?",
  "Fourth pick! We're almost there. What's essential?",
  'Last one! Your fifth and final desert island song. Make it count!',
];

const DESERT_ISLAND_HINTS = [
  'Think about songs that have been with you through important moments.',
  "What song would you want to hear when you're happy? When you're sad?",
  'Is there a song that reminds you of someone special?',
  'What song makes you feel most like yourself?',
];

export class DesertIslandDiscsGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;

  constructor(personaId: string) {
    this.djStyle = getDJStyle(personaId);
  }

  async initialize(): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const initialState: DesertIslandDiscsData = {
      pickedSongs: [],
      currentPrompt: DESERT_ISLAND_PROMPTS[1],
      totalPicks: 5,
    };

    return {
      initialState: toStateRecord(initialState),
      totalRounds: 5,
      welcomeMessage: this.getWelcomeMessage(),
    };
  }

  async evaluateAnswer(answer: string, gameData: Record<string, unknown>): Promise<GameResult> {
    const data = asDesertIslandDiscsData(gameData);
    const songName = answer.trim();
    const result = await searchSong(songName);

    if (result.found && result.track) {
      data.pickedSongs.push({
        name: result.track.name,
        artist: result.track.artist,
      });

      if (result.track.previewUrl && isMusicAvailable()) {
        log.info({ song: result.track.name }, '🎮 Playing Desert Island pick');
        await playGameTrack(result.track);
      }
    } else {
      data.pickedSongs.push({ name: songName });
    }

    if (data.pickedSongs.length >= data.totalPicks) {
      stopGameTrack();

      const sharedGameMemory = getSharedGameMemory();
      if (sharedGameMemory) {
        sharedGameMemory.desertIslandPicks = data.pickedSongs.map((s) =>
          s.artist ? `${s.name} by ${s.artist}` : s.name
        );
        sharedGameMemory.updatedAt = new Date();
        log.info({ picks: sharedGameMemory.desertIslandPicks }, '🏝️ Saved Desert Island picks');
      }

      return {
        correct: true,
        pointsEarned: 100,
        feedback: this.getFinalFeedback(data.pickedSongs),
        gameOver: true,
        finalScore: 100,
      };
    }

    return {
      correct: true,
      pointsEarned: 20,
      feedback: this.getPickFeedback(songName, data.pickedSongs.length),
      gameOver: false,
    };
  }

  async setupNextRound(
    gameData: Record<string, unknown>,
    nextRound: number
  ): Promise<Record<string, unknown>> {
    const data = asDesertIslandDiscsData(gameData);
    return toStateRecord({
      ...data,
      currentPrompt:
        DESERT_ISLAND_PROMPTS[nextRound] || DESERT_ISLAND_PROMPTS[DESERT_ISLAND_PROMPTS.length - 1],
    });
  }

  getHint(): string | null {
    return pickRandomItem(DESERT_ISLAND_HINTS);
  }

  async handleSkip(): Promise<GameResult> {
    return {
      correct: false,
      pointsEarned: 0,
      feedback: 'Take your time! This is a big decision. What song comes to mind?',
      gameOver: false,
    };
  }

  private getWelcomeMessage(): string {
    let message = pickStyleLine(this.djStyle.style, {
      hype: [
        `<emotion value="happy"/><break time="100ms"/>Desert Island Discs! You're stranded on an island with only 5 songs. Forever. What are they? Let's GO!`,
      ],
      chill: [
        `<break time="200ms"/>Desert Island Discs. Classic. Five songs for the rest of your life. No pressure. What's your first pick?`,
      ],
      mindful: [
        `<break time="200ms"/>Let's play Desert Island Discs. Imagine you can only hear 5 songs ever again. What music would you want with you?`,
      ],
      warm: [
        `<break time="150ms"/>Time for Desert Island Discs! Pick 5 songs you'd bring to a desert island. I'll play a clip of each one as you pick them. What's your first?`,
      ],
      playful: [
        `<emotion value="happy"/><break time="100ms"/>Ooh Desert Island Discs! Only 5 songs FOREVER. This is tough! What's number one?`,
      ],
    });

    const sharedGameMemory = getSharedGameMemory();
    if (sharedGameMemory?.desertIslandPicks && sharedGameMemory.desertIslandPicks.length > 0) {
      const previousPicks = sharedGameMemory.desertIslandPicks.slice(0, 2);
      const reminderPhrases = [
        `Last time you picked "${previousPicks[0]}" first. Changed your mind since then?`,
        `I remember your picks from before: ${previousPicks.join(', ')}... Let's see if anything's changed!`,
        `Interesting to see if you'd pick the same songs again. Your last #1 was "${previousPicks[0]}"...`,
      ];
      message = `${pickRandomItem(reminderPhrases)}\n\n${message}`;
    }

    return message;
  }

  private getPickFeedback(songName: string, pickNumber: number): string {
    return pickStyleLine(this.djStyle.style, {
      hype: [`<emotion value="happy"/>"${songName}"! Great choice! ${5 - pickNumber} more to go!`],
      chill: [`<break time="100ms"/>"${songName}". Nice. ${5 - pickNumber} left.`],
      warm: [
        `<break time="100ms"/>"${songName}" - I love it! ${5 - pickNumber} more picks. What's next?`,
      ],
      playful: [`<emotion value="happy"/>"${songName}"! Yes! ${5 - pickNumber} to go!`],
    });
  }

  private getFinalFeedback(songs: Array<{ name: string; artist?: string }>): string {
    const songList = songs
      .map((s, i) => `${i + 1}. ${s.name}${s.artist ? ` by ${s.artist}` : ''}`)
      .join('\n');

    return pickStyleLine(this.djStyle.style, {
      hype: [
        `<emotion value="happy"/>Your Desert Island Playlist:\n${songList}\n\nThat's a FIRE playlist! You'd survive in style!`,
      ],
      chill: [
        `<break time="200ms"/>Your picks:\n${songList}\n\nSolid choices. I'd survive on those.`,
      ],
      warm: [
        `<break time="150ms"/>Your Desert Island Discs:\n${songList}\n\nWhat a beautiful selection. I learned something about you!`,
      ],
      playful: [
        `<emotion value="happy"/>Your island jams:\n${songList}\n\nOkay I would totally hang on that island with you!`,
      ],
    });
  }
}
