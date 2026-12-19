/**
 * Dialogue templates and memory decorations for Name That Tune.
 *
 * @module services/games/music-games/name-that-tune-copy
 */

import { getMusicalDNAMessage } from '../game-intelligence.js';
import { getSharedGameMemory, pickRandom, pickStyleMessage } from './shared.js';

export const ENCOURAGEMENTS = [
  "Don't worry, I'll find you something you might know better next!",
  "These are tricky ones! Let's try a different vibe.",
  'Hang in there! Music knowledge is like a muscle.',
] as const;

export function buildWelcomeIntro(style: string, rounds: number): string {
  const intros: Record<string, readonly string[]> = {
    hype: [
      `<emotion value="happy"/><break time="100ms"/>Name That Tune! ${rounds} rounds, let's GO! I'll play a song, you guess it.`,
    ],
    chill: [
      `<break time="200ms"/>Alright, Name That Tune. ${rounds} rounds. I'll play something, you tell me what it is.`,
    ],
    mindful: [
      `<break time="200ms"/>Let's play Name That Tune. ${rounds} songs. Listen carefully and trust your instincts.`,
    ],
    warm: [
      `<break time="150ms"/>Time for Name That Tune! I'll play ${rounds} songs and you guess them. No pressure, just fun!`,
    ],
    sophisticated: [
      `<break time="150ms"/>Name That Tune. ${rounds} rounds. Shall we test your musical knowledge?`,
    ],
    playful: [
      `<emotion value="happy"/><break time="100ms"/>Ooh! Name That Tune time! ${rounds} songs! I bet I can stump you!`,
    ],
  };
  return pickStyleMessage(intros, style);
}

export function decorateWelcomeWithMemory(baseMessage: string): string {
  const memory = getSharedGameMemory();
  if (!memory) return baseMessage;

  let message = baseMessage;
  const stats = memory.gameStats['name-that-tune'] as
    { gamesPlayed: number; highScore: number } | undefined;
  if (stats && stats.gamesPlayed > 0) {
    const memoryPhrases = [
      `We've played ${stats.gamesPlayed} times! Your high score is ${stats.highScore}. Let's beat it!`,
      `I remember you! Your best game was ${stats.highScore} points. Ready to go higher?`,
      `Your fastest guess last time was impressive. Let's see if you can beat it!`,
    ];
    const streak = memory.currentStreak ?? 0;
    message =
      streak >= 3
        ? `🔥 You were on a ${streak} streak last time! ${message}`
        : `${pickRandom(memoryPhrases)}\n\n${message}`;
  }

  if (stats && stats.gamesPlayed >= 5) {
    const dnaMessage = getMusicalDNAMessage(memory);
    if (dnaMessage && Math.random() < 0.3) {
      message = `${message}\n\n💭 Quick note: ${dnaMessage}`;
    }
  }
  return message;
}

export function buildCorrectFeedback(
  style: string,
  song: { name: string; artist: string }
): string {
  const feedbacks: Record<string, readonly string[]> = {
    hype: [
      `<emotion value="happy"/>YES! That's "${song.name}" by ${song.artist}! Nice one!`,
      `<emotion value="happy"/>Boom! ${song.artist} - "${song.name}"! You got it!`,
    ],
    chill: [
      `<break time="100ms"/>Nice. "${song.name}" by ${song.artist}. You know your music.`,
      `<break time="100ms"/>Yep, that's ${song.artist}. Good ear.`,
    ],
    warm: [
      `<break time="100ms"/>That's it! "${song.name}" by ${song.artist}. Well done!`,
      `<break time="100ms"/>Correct! ${song.artist} with "${song.name}". Nice!`,
    ],
    playful: [`<emotion value="happy"/>Ding ding ding! "${song.name}"! You're good at this!`],
  };
  return `${pickStyleMessage(feedbacks, style)}\n\n🎵 Ready for the next one?`;
}

export function buildWrongFeedback(style: string, song: { name: string; artist: string }): string {
  const feedbacks: Record<string, readonly string[]> = {
    hype: [`<break time="100ms"/>Ooh, not quite! That was "${song.name}" by ${song.artist}!`],
    chill: [`<break time="150ms"/>Nope. That was ${song.artist} - "${song.name}".`],
    warm: [`<break time="100ms"/>Close! It was "${song.name}" by ${song.artist}. Good try though!`],
    playful: [`<break time="100ms"/>Aww! It was "${song.name}"! Tricky one!`],
  };
  return `${pickStyleMessage(feedbacks, style)}\n\n🎵 Let's try another!`;
}
