/**
 * Name That Tune Persona Copy
 *
 * DJ-style intro and round feedback templates for Name That Tune.
 *
 * @module services/games/music-games/name-that-tune-copy
 */

import { pickStyleLine } from './game-memory-ref.js';

export const ENCOURAGEMENTS = [
  "Don't worry, I'll find you something you might know better next...",
  "These are tricky ones! Let's try a different vibe.",
  'Hang in there! Music knowledge is like a muscle.',
];

export function formatNameThatTuneIntro(style: string, rounds: number): string {
  return pickStyleLine(style, {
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
  });
}

export function formatNameThatTuneCorrectFeedback(
  style: string,
  song: { name: string; artist: string }
): string {
  const line = pickStyleLine(style, {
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
  });
  return `${line}\n\n🎵 Ready for the next one?`;
}

export function formatNameThatTuneWrongFeedback(
  style: string,
  song: { name: string; artist: string }
): string {
  const line = pickStyleLine(style, {
    hype: [`<break time="100ms"/>Ooh, not quite! That was "${song.name}" by ${song.artist}!`],
    chill: [`<break time="150ms"/>Nope. That was ${song.artist} - "${song.name}".`],
    warm: [`<break time="100ms"/>Close! It was "${song.name}" by ${song.artist}. Good try though!`],
    playful: [`<break time="100ms"/>Aww! It was "${song.name}"! Tricky one!`],
  });
  return `${line}\n\n🎵 Let's try another!`;
}
