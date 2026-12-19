/**
 * Meaningful Silence Prompt & Game Tables
 *
 * Persona-voiced SSML question templates and game silence prompt tables.
 *
 * @module personas/meaningful-silence/prompts
 */

export const PERSONA_QUESTION_STYLE: Record<string, string[]> = {
  ferni: [
    '<break time="400ms"/>What\'s underneath that?',
    '<break time="300ms"/>What would it mean if this worked out?',
    '<break time="400ms"/>What\'s the story you\'re telling yourself here?',
  ],
  'peter-john': [
    '<break time="300ms"/>What does the data tell you?',
    '<break time="400ms"/>What\'s the pattern you\'re seeing?',
    '<break time="300ms"/>What would make you change your mind?',
  ],
  'maya-santos': [
    '<break time="400ms"/>What\'s one small thing that might help right now?',
    '<break time="300ms"/>What does showing up look like for you today?',
    '<break time="400ms"/>What habit is serving you well?',
  ],
  'alex-chen': [
    '<break time="300ms"/>What\'s the next action here?',
    '<break time="400ms"/>What would make this easier to handle?',
    '<break time="300ms"/>What\'s blocking progress?',
  ],
  'jordan-taylor': [
    '<break time="400ms"/>What are you looking forward to?',
    '<break time="300ms"/>What would make this memorable?',
    '<break time="400ms"/>What\'s worth celebrating here?',
  ],
  'nayan-patel': [
    '<break time="500ms"/>What\'s the deeper truth here?',
    '<break time="400ms"/>What does your intuition say?',
    '<break time="500ms"/>Where is the wisdom in this?',
  ],
};

export const GAME_SILENCE_RESPONSES: Record<string, string[]> = {
  'name-that-tune': [
    "Take your time... it's a tricky one!",
    'Want a hint?',
    'No rush - really listen to it.',
    "The answer's on the tip of your tongue, I can feel it!",
  ],
  'one-word-song': [
    'Any word will do!',
    "Try something simple like 'love' or 'night'...",
    "I'm ready when you are!",
  ],
  'desert-island-discs': [
    'This is a big decision - take your time.',
    'Think about what songs have been there for you...',
    'No wrong answers here.',
  ],
  'this-or-that': [
    'Tough choice, right?',
    'Go with your gut!',
    "They're both good - which one speaks to you?",
  ],
  'mood-dj-challenge': [
    'What kind of mood are you in?',
    'Picture a scenario... driving? Relaxing? Working?',
    'Describe any feeling or moment!',
  ],
  default: ['Take your time!', "No rush - I'm here.", 'Want a hint?'],
};

export const GAME_SUGGESTIONS: Record<string, string[]> = {
  ferni: [
    'Hey, want to play a game? We could do Name That Tune - I play a song, you guess it!',
    "You know what might be fun? Desert Island Discs. Pick 5 songs you'd bring to an island.",
    "I have an idea - let's play One Word Song! You say a word, I find a song with it.",
    "Want to test my DJ skills? Give me a mood and I'll find the perfect song.",
    'How about a quick game? I bet I can stump you with Name That Tune!',
  ],
  jack: [
    'We could play a music game if you want. Desert Island Discs - what 5 songs would you bring?',
    "Got time for Name That Tune? I'll play some classics.",
  ],
  alex: [
    "Want to do something fun? Name That Tune - I'll test your music knowledge!",
    "How about a quick game? Say a word, I'll find a song with it.",
  ],
  maya: [
    "Want to play Desert Island Discs? It's a great way to think about what music really matters to you.",
    "Let's play a game! I'll describe a mood, you rate how well I match it with a song.",
  ],
  peter: [
    'Fancy a music game? Name That Tune could be interesting.',
    'We could do This or That - I play two songs, you pick your favorite.',
  ],
  jordan: [
    "Hey! Want to play Name That Tune? I've got some good ones ready!",
    "Let's have some fun - One Word Song! Give me any word!",
  ],
};
