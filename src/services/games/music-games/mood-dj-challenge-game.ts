/**
 * Mood DJ Challenge Game Implementation
 *
 * User describes a mood or scenario, the agent finds and plays a matching
 * song, and the user rates the pick from 1 to 5.
 *
 * @module services/games/music-games/mood-dj-challenge-game
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getDJStyle } from '../../dj-service.js';
import type { IGameImplementation } from '../game-engine.js';
import {
  isMusicAvailable,
  playGameTrack,
  searchSongForMood,
  stopGameTrack,
} from '../game-music.js';
import type { GameResult, MoodDJChallengeData } from '../types.js';
import {
  asMoodDJChallengeData,
  pickRandomItem,
  pickStyleLine,
  toStateRecord,
} from './game-memory-ref.js';

const log = getLogger();

const MOOD_SCENARIO_HINTS = [
  "Try: 'Driving at sunset'",
  "Try: 'Rainy Sunday morning'",
  "Try: 'Getting ready for a party'",
  "Try: 'Working late at night'",
  "Try: 'Missing someone'",
  "Try: 'Feeling on top of the world'",
  "Try: 'Need to focus and concentrate'",
];

export class MoodDJChallengeGame implements IGameImplementation {
  private djStyle: ReturnType<typeof getDJStyle>;

  constructor(personaId: string) {
    this.djStyle = getDJStyle(personaId);
  }

  async initialize(): Promise<{
    initialState: Record<string, unknown>;
    totalRounds: number;
    welcomeMessage: string;
  }> {
    const initialState: MoodDJChallengeData = {
      currentMood: null,
      pickedSong: null,
      userRating: null,
      history: [],
    };

    return {
      initialState: toStateRecord(initialState),
      totalRounds: 5,
      welcomeMessage: this.getWelcomeMessage(),
    };
  }

  async evaluateAnswer(answer: string, gameData: Record<string, unknown>): Promise<GameResult> {
    const data = asMoodDJChallengeData(gameData);

    if (data.pickedSong && data.userRating === null) {
      const rating = parseInt(answer);
      if (rating >= 1 && rating <= 5) {
        data.userRating = rating;
        data.history.push({
          mood: data.currentMood!,
          song: data.pickedSong.name,
          rating,
        });

        stopGameTrack();

        return {
          correct: rating >= 3,
          pointsEarned: rating * 20,
          feedback: this.getRatingFeedback(rating),
          gameOver: false,
        };
      }
      return {
        correct: false,
        pointsEarned: 0,
        feedback: "Rate my pick from 1 to 5! How'd I do?",
        gameOver: false,
      };
    }

    const mood = answer.trim();
    log.info({ mood }, '🎮 Searching for mood-matching song');

    const result = await searchSongForMood(mood);
    if (!result.found || !result.track) {
      return {
        correct: false,
        pointsEarned: 0,
        feedback: `Hmm, "${mood}" is tricky. Let me think... try describing it differently?`,
        gameOver: false,
      };
    }

    data.currentMood = mood;
    data.pickedSong = {
      name: result.track.name,
      artist: result.track.artist,
      previewUrl: result.track.previewUrl,
    };
    data.userRating = null;

    if (result.track.previewUrl && isMusicAvailable()) {
      log.info({ song: result.track.name, mood }, '🎮 Playing mood-matched song');
      await playGameTrack(result.track);
    }

    return {
      correct: true,
      pointsEarned: 0,
      feedback: this.getSongPickFeedback(mood, result.track),
      gameOver: false,
    };
  }

  async setupNextRound(gameData: Record<string, unknown>): Promise<Record<string, unknown>> {
    const data = asMoodDJChallengeData(gameData);
    return toStateRecord({
      ...data,
      currentMood: null,
      pickedSong: null,
      userRating: null,
    });
  }

  getHint(): string | null {
    return pickRandomItem(MOOD_SCENARIO_HINTS);
  }

  async handleSkip(): Promise<GameResult> {
    stopGameTrack();
    return {
      correct: false,
      pointsEarned: 0,
      feedback: "Give me a mood or scenario and I'll find the perfect song!",
      gameOver: false,
    };
  }

  private getWelcomeMessage(): string {
    return (
      `<break time="150ms"/>Mood DJ Challenge! Describe a mood or scenario, and I'll find the perfect song.\n\n` +
      `Then rate my pick from 1 to 5!\n\n` +
      `What's the mood?`
    );
  }

  private getSongPickFeedback(mood: string, song: { name: string; artist: string }): string {
    const line = pickStyleLine(this.djStyle.style, {
      hype: [
        `<emotion value="happy"/>"${mood}"? Oh I got this! Here's "${song.name}" by ${song.artist}!`,
      ],
      chill: [
        `<break time="100ms"/>"${mood}", <break time="100ms"/>"${song.name}" by ${song.artist}. How'd I do?`,
      ],
      warm: [
        `<break time="100ms"/>For "${mood}", <break time="100ms"/>I'm thinking "${song.name}" by ${song.artist}.`,
      ],
    });
    return `${line}\n\n🎵 Playing now! Rate my pick 1-5!`;
  }

  private getRatingFeedback(rating: number): string {
    if (rating >= 4) {
      return `<emotion value="happy"/>Yes! I knew it! Give me another mood!`;
    }
    if (rating >= 3) {
      return `Not bad! Let me try again with another mood.`;
    }
    return `Ouch! Okay, I can do better. Another mood?`;
  }
}
