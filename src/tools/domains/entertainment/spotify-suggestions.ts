/**
 * Mood-based music suggestions extracted from `spotify.ts`.
 */

const MOOD_SUGGESTIONS: Record<string, string[]> = {
  focus: [
    'Beethoven Symphony',
    'Bach Cello Suites',
    'classical piano Mozart',
    'jazz instrumental Dave Brubeck',
    'Glenn Gould piano',
  ],
  relaxing: [
    'Frank Sinatra In The Wee Small Hours',
    'Nat King Cole Unforgettable',
    'Tony Bennett I Left My Heart',
    'smooth jazz Chet Baker',
    'classical guitar Segovia',
    'Ella Fitzgerald Cole Porter',
  ],
  energizing: [
    'Glenn Miller In The Mood',
    'Benny Goodman Sing Sing Sing',
    'Duke Ellington Take The A Train',
    'Count Basie swing',
    'Louis Armstrong What A Wonderful World',
    'big band swing',
  ],
  stressed: [
    'Debussy Clair de Lune',
    'calm classical Chopin Nocturnes',
    'Beethoven Moonlight Sonata',
    'peaceful piano classical',
    'baroque music relaxing',
  ],
  celebrating: [
    'Frank Sinatra New York New York',
    'Louis Armstrong What A Wonderful World',
    'Dean Martin Thats Amore',
    'Tony Bennett The Good Life',
    'Nat King Cole L-O-V-E',
    'swing celebration music',
  ],
  thinking: [
    'Beethoven Symphony No 9',
    'Mozart Piano Concerto',
    'Bach Well Tempered Clavier',
    'classical thinking music',
    'jazz Dave Brubeck Take Five',
  ],
  nostalgic: [
    'Big Band 1940s',
    'Andrews Sisters',
    'Bing Crosby',
    'Artie Shaw',
    'Tommy Dorsey',
    'Glenn Miller Orchestra',
  ],
};

export function getJackMusicSuggestion(mood: string): string {
  const moodLower = mood.toLowerCase();
  let moodKey = 'relaxing';

  for (const key of Object.keys(MOOD_SUGGESTIONS)) {
    if (moodLower.includes(key)) {
      moodKey = key;
      break;
    }
  }

  if (moodLower.includes('work') || moodLower.includes('concentrate')) moodKey = 'focus';
  if (moodLower.includes('calm') || moodLower.includes('chill') || moodLower.includes('unwind'))
    moodKey = 'relaxing';
  if (moodLower.includes('happy') || moodLower.includes('upbeat') || moodLower.includes('pump'))
    moodKey = 'energizing';
  if (moodLower.includes('anxious') || moodLower.includes('worried') || moodLower.includes('tense'))
    moodKey = 'stressed';
  if (
    moodLower.includes('party') ||
    moodLower.includes('celebrat') ||
    moodLower.includes('good news')
  )
    moodKey = 'celebrating';
  if (moodLower.includes('old') || moodLower.includes('memory') || moodLower.includes('remember'))
    moodKey = 'nostalgic';
  if (moodLower.includes('deep') || moodLower.includes('philosoph')) moodKey = 'thinking';

  const options = MOOD_SUGGESTIONS[moodKey];
  return options[Math.floor(Math.random() * options.length)];
}
