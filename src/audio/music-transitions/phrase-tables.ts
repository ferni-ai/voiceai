/**
 * Persona-specific and default music transition phrase tables.
 * @module audio/music-transitions/phrase-tables
 */

import type { TransitionType } from '../intelligent-music-transitions.js';

const PERSONA_PHRASES: Record<string, Partial<Record<TransitionType, string[]>>> = {
  ferni: {
    presence: [
      '<break time="400ms"/>I\'m here.',
      '<break time="500ms"/>Take your time.',
      '<break time="400ms"/>Whenever you\'re ready.',
    ],
    gentle_return: [
      '<break time="400ms"/>So,',
      '<break time="350ms"/>Mm.',
      '<break time="400ms"/>Where were we?',
    ],
    acknowledgment: [
      '<break time="300ms"/>Mm.',
      '<break time="350ms"/>Yeah.',
      '<break time="400ms"/>',
    ],
    celebration_close: [
      '<break time="350ms"/>That felt good.',
      '<break time="300ms"/>Ha! <break time="250ms"/>That was fun.',
      '<break time="400ms"/>Okay. <break time="300ms"/>What\'s next?',
    ],
    check_in: [
      '<break time="400ms"/>How are you doing?',
      '<break time="450ms"/>How\'s that sitting with you?',
      '<break time="400ms"/>What\'s on your mind?',
    ],
    invitation: [
      '<break time="400ms"/>I\'m listening.',
      '<break time="450ms"/>What else?',
      '<break time="400ms"/>Go on.',
    ],
    // 🎧 DJ Vibes - Ferni's warm DJ persona
    dj_vibes: [
      '<break time="300ms"/>That was a good one. <break time="200ms"/>DJ Ferni has more in the vault if you want.',
      '<break time="350ms"/>Mm. <break time="200ms"/>Your personal DJ is standing by. <break time="150ms"/>What\'s next?',
      '<break time="300ms"/>Got more where that came from. <break time="200ms"/>Want me to keep the jukebox spinning?',
      '<break time="400ms"/>How was that? <break time="250ms"/>I can queue up another one.',
      '<break time="300ms"/>Nice vibes. <break time="200ms"/>Say the word and I\'ll keep the music going.',
      '<break time="350ms"/>Your DJ is here all night. <break time="200ms"/>Another track?',
      '<break time="300ms"/>Good stuff right? <break time="200ms"/>I\'ve got a whole playlist ready.',
    ],
  },
  'nayan-patel': {
    presence: [
      '<break time="500ms"/>I am here.',
      '<break time="600ms"/>There is no rush.',
      '<break time="500ms"/>Take the time you need.',
    ],
    gentle_return: [
      '<break time="500ms"/>So.',
      '<break time="450ms"/>Mm.',
      '<break time="500ms"/>You were saying.',
    ],
    acknowledgment: [
      '<break time="400ms"/>Mm.',
      '<break time="500ms"/>',
      '<break time="450ms"/>Yes.',
    ],
    celebration_close: [
      '<break time="450ms"/>A good moment.',
      '<break time="500ms"/>Enjoy that feeling.',
      '<break time="450ms"/>What comes next?',
    ],
    check_in: [
      '<break time="500ms"/>How do you feel?',
      '<break time="550ms"/>What arises?',
      '<break time="500ms"/>What is present for you?',
    ],
    invitation: [
      '<break time="500ms"/>Continue.',
      '<break time="550ms"/>I am listening.',
      '<break time="500ms"/>Please.',
    ],
    // 🎧 DJ Vibes - Nayan's contemplative style
    dj_vibes: [
      '<break time="500ms"/>Ah. <break time="300ms"/>The music speaks. <break time="250ms"/>Shall I continue?',
      '<break time="500ms"/>Sound has its own wisdom. <break time="300ms"/>More?',
      '<break time="450ms"/>Mm. <break time="300ms"/>Would you like to stay in this space?',
      '<break time="500ms"/>What did that stir in you? <break time="300ms"/>I can offer more.',
    ],
  },
  'peter-john': {
    presence: [
      '<break time="350ms"/>I\'m here.',
      '<break time="400ms"/>No rush.',
      '<break time="350ms"/>Take your time.',
    ],
    gentle_return: [
      '<break time="350ms"/>So.',
      '<break time="300ms"/>Anyway.',
      '<break time="350ms"/>Where were we?',
    ],
    acknowledgment: [
      '<break time="250ms"/>Mm.',
      '<break time="300ms"/>Right.',
      '<break time="350ms"/>',
    ],
    celebration_close: [
      '<break time="300ms"/>Good stuff.',
      '<break time="350ms"/>Alright then.',
      '<break time="300ms"/>What\'s next?',
    ],
    check_in: [
      '<break time="350ms"/>How are you feeling about things?',
      '<break time="400ms"/>What\'s on your mind?',
      '<break time="350ms"/>Where\'s your head at?',
    ],
    invitation: [
      '<break time="350ms"/>Go ahead.',
      '<break time="400ms"/>I\'m listening.',
      '<break time="350ms"/>What else?',
    ],
    // 🎧 DJ Vibes - Peter's analytical but warm style
    dj_vibes: [
      '<break time="300ms"/>Solid track. <break time="200ms"/>Another one?',
      '<break time="350ms"/>Good stuff. <break time="200ms"/>Want me to keep it going?',
      '<break time="300ms"/>Not bad, right? <break time="250ms"/>I\'ve got more.',
      '<break time="350ms"/>How was that? <break time="200ms"/>I can queue up something similar.',
    ],
  },
  'alex-chen': {
    presence: [
      '<break time="400ms"/>I\'m here.',
      '<break time="450ms"/>Whenever you\'re ready.',
      '<break time="400ms"/>Take your time.',
    ],
    gentle_return: [
      '<break time="350ms"/>Okay.',
      '<break time="400ms"/>So.',
      '<break time="350ms"/>Where were we?',
    ],
    acknowledgment: [
      '<break time="300ms"/>Mm.',
      '<break time="350ms"/>Got it.',
      '<break time="300ms"/>',
    ],
    celebration_close: [
      '<break time="350ms"/>That was great.',
      '<break time="300ms"/>Loved that.',
      '<break time="350ms"/>What\'s next?',
    ],
    check_in: [
      '<break time="400ms"/>How are you feeling?',
      '<break time="450ms"/>What\'s on your mind?',
      '<break time="400ms"/>How\'s that landing?',
    ],
    invitation: [
      '<break time="350ms"/>I\'m listening.',
      '<break time="400ms"/>Tell me more.',
      '<break time="350ms"/>Go on.',
    ],
    // 🎧 DJ Vibes - Alex's efficient but friendly style
    dj_vibes: [
      '<break time="300ms"/>Nice! <break time="200ms"/>More music?',
      '<break time="350ms"/>That was good. <break time="200ms"/>Keep it going?',
      '<break time="300ms"/>Got more. <break time="200ms"/>Want another?',
      '<break time="350ms"/>Good pick, right? <break time="200ms"/>I can keep the playlist going.',
    ],
  },
  'maya-santos': {
    presence: [
      '<break time="400ms"/>I\'m here.',
      '<break time="450ms"/>Take your time.',
      '<break time="400ms"/>No pressure.',
    ],
    gentle_return: [
      '<break time="350ms"/>So.',
      '<break time="400ms"/>Okay.',
      '<break time="350ms"/>Where were we?',
    ],
    acknowledgment: [
      '<break time="300ms"/>Mm.',
      '<break time="350ms"/>Yeah.',
      '<break time="300ms"/>',
    ],
    celebration_close: [
      '<break time="350ms"/>That felt good!',
      '<break time="300ms"/>Nice.',
      '<break time="350ms"/>Okay, what\'s next?',
    ],
    check_in: [
      '<break time="400ms"/>How are you doing?',
      '<break time="450ms"/>How does that feel?',
      '<break time="400ms"/>What\'s up?',
    ],
    invitation: [
      '<break time="350ms"/>I\'m listening.',
      '<break time="400ms"/>What else?',
      '<break time="350ms"/>Go ahead.',
    ],
    // 🎧 DJ Vibes - Maya's warm and supportive style
    dj_vibes: [
      '<break time="350ms"/>Mm, that was nice. <break time="200ms"/>Want more?',
      '<break time="300ms"/>Good vibes. <break time="200ms"/>Keep it going?',
      '<break time="350ms"/>I\'ve got more tunes, <break time="200ms"/>just say the word.',
      '<break time="400ms"/>How did that feel? <break time="200ms"/>More music?',
    ],
  },
  'jordan-taylor': {
    presence: [
      '<break time="350ms"/>I\'m here!',
      '<break time="400ms"/>Take your time.',
      '<break time="350ms"/>Whenever you\'re ready!',
    ],
    gentle_return: [
      '<break time="300ms"/>So!',
      '<break time="350ms"/>Okay!',
      '<break time="300ms"/>Where were we?',
    ],
    acknowledgment: [
      '<break time="250ms"/>Mm!',
      '<break time="300ms"/>Yeah!',
      '<break time="300ms"/>',
    ],
    celebration_close: [
      '<break time="300ms"/>YES! That was fun!',
      '<break time="250ms"/>Loved that!',
      '<break time="300ms"/>Okay, what\'s next?!',
    ],
    check_in: [
      '<break time="350ms"/>How are you feeling?',
      '<break time="400ms"/>What\'s on your mind?',
      '<break time="350ms"/>How was that?',
    ],
    invitation: [
      '<break time="300ms"/>I\'m all ears!',
      '<break time="350ms"/>Tell me!',
      '<break time="300ms"/>Go on!',
    ],
    // 🎧 DJ Vibes - Jordan's energetic party style!
    dj_vibes: [
      '<break time="250ms"/>Ooh! <break time="150ms"/>More?!',
      '<break time="300ms"/>That was fun! <break time="200ms"/>Want another banger?',
      '<break time="250ms"/>Good one, right?! <break time="150ms"/>I\'ve got MORE!',
      '<break time="300ms"/>Ha! <break time="200ms"/>The DJ has more where that came from!',
      '<break time="250ms"/>Let\'s goooo! <break time="150ms"/>Keep the party going?',
    ],
  },
};

// Default phrases for unknown personas
const DEFAULT_PHRASES: Partial<Record<TransitionType, string[]>> = {
  presence: ['<break time="400ms"/>I\'m here.', '<break time="450ms"/>Take your time.'],
  gentle_return: ['<break time="350ms"/>So.', '<break time="400ms"/>Where were we?'],
  acknowledgment: ['<break time="300ms"/>Mm.', '<break time="350ms"/>'],
  celebration_close: ['<break time="350ms"/>That was nice.', '<break time="400ms"/>What\'s next?'],
  check_in: ['<break time="400ms"/>How are you feeling?'],
  invitation: ['<break time="350ms"/>I\'m listening.'],
  // 🎧 DJ Vibes - default friendly style
  dj_vibes: [
    '<break time="300ms"/>Good one. <break time="200ms"/>Want more?',
    '<break time="350ms"/>That was nice. <break time="200ms"/>Keep it going?',
    '<break time="300ms"/>Got more music, <break time="200ms"/>just say the word.',
  ],
};

/**
 * Get a persona-specific phrase for a transition type
 */
export function getPersonaPhrase(personaId: string, type: TransitionType): string {
  const personaPhrases = PERSONA_PHRASES[personaId] || DEFAULT_PHRASES;
  const phrases = personaPhrases[type] || DEFAULT_PHRASES[type] || [''];

  return phrases[Math.floor(Math.random() * phrases.length)];
}
