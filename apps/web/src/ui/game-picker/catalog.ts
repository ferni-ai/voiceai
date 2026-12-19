import type { GameOption } from './types.js';

export const GAME_PICKER_ICONS = {
  music: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  messageCircle: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>`,
  palmtree: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8c0-2.76-2.46-5-5.5-5S2 5.24 2 8h2l1-1 1 1h4"/><path d="M13 7.14A5.82 5.82 0 0 1 16.5 6c3.04 0 5.5 2.24 5.5 5h-3l-1-1-1 1h-3"/><path d="M5.89 9.71c-2.15 2.15-2.3 5.47-.35 7.43l4.24-4.25.7-.7.71-.71 2.12-2.12c-1.95-1.96-5.27-1.8-7.42.35z"/><path d="M11 15.5c.5 2.5-.17 4.5-1 6.5h4c2-5.5-.5-12-1-14"/></svg>`,
  zap: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  headphones: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></svg>`,
  gamepad: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><line x1="15" y1="13" x2="15.01" y2="13"/><line x1="18" y1="11" x2="18.01" y2="11"/><rect x="2" y="6" width="20" height="12" rx="2"/></svg>`,
  lightbulb: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>`,
  mic: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`,
  clock: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  grid: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>`,
  helpCircle: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>`,
  link: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  scale: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>`,
  book: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  heart: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
  smile: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>`,
  target: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>`,
  newspaper: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>`,
  compass: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
  star: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  cookie: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"/><path d="M8.5 8.5v.01"/><path d="M16 15.5v.01"/><path d="M12 12v.01"/><path d="M11 17v.01"/><path d="M7 14v.01"/></svg>`,
  sparkles: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>`,
};

// Music Games - Main category
export const MUSIC_GAMES: GameOption[] = [
  { id: 'name-that-tune', nameKey: 'gamePicker.nameThatTune', descriptionKey: 'gamePicker.nameThatTuneDesc', icon: GAME_PICKER_ICONS.music, difficulty: 'medium', duration: '3-5 min', category: 'music' },
  { id: 'one-word-song', nameKey: 'gamePicker.oneWordSong', descriptionKey: 'gamePicker.oneWordSongDesc', icon: GAME_PICKER_ICONS.messageCircle, difficulty: 'easy', duration: '2-3 min', category: 'music' },
  { id: 'desert-island-discs', nameKey: 'gamePicker.desertIslandDiscs', descriptionKey: 'gamePicker.desertIslandDiscsDesc', icon: GAME_PICKER_ICONS.palmtree, difficulty: 'easy', duration: '5-10 min', category: 'music' },
  { id: 'this-or-that', nameKey: 'gamePicker.thisOrThat', descriptionKey: 'gamePicker.thisOrThatDesc', icon: GAME_PICKER_ICONS.zap, difficulty: 'easy', duration: '2-3 min', category: 'music' },
  { id: 'mood-dj-challenge', nameKey: 'gamePicker.moodDJChallenge', descriptionKey: 'gamePicker.moodDJChallengeDesc', icon: GAME_PICKER_ICONS.headphones, difficulty: 'medium', duration: '3-5 min', category: 'music' },
  { id: 'finish-the-lyric', nameKey: 'gamePicker.finishTheLyric', descriptionKey: 'gamePicker.finishTheLyricDesc', icon: GAME_PICKER_ICONS.mic, difficulty: 'medium', duration: '3-5 min', category: 'music' },
  { id: 'decade-challenge', nameKey: 'gamePicker.decadeChallenge', descriptionKey: 'gamePicker.decadeChallengeDesc', icon: GAME_PICKER_ICONS.clock, difficulty: 'medium', duration: '3-5 min', category: 'music' },
];

// Text Games - Fun non-music games
export const TEXT_GAMES: GameOption[] = [
  { id: 'tic-tac-toe', nameKey: 'gamePicker.ticTacToe', descriptionKey: 'gamePicker.ticTacToeDesc', icon: GAME_PICKER_ICONS.grid, difficulty: 'easy', duration: '2-3 min', category: 'text' },
  { id: '20-questions', nameKey: 'gamePicker.twentyQuestions', descriptionKey: 'gamePicker.twentyQuestionsDesc', icon: GAME_PICKER_ICONS.helpCircle, difficulty: 'medium', duration: '5-10 min', category: 'text' },
  { id: 'word-association', nameKey: 'gamePicker.wordAssociation', descriptionKey: 'gamePicker.wordAssociationDesc', icon: GAME_PICKER_ICONS.link, difficulty: 'easy', duration: '2-3 min', category: 'text' },
  { id: 'would-you-rather', nameKey: 'gamePicker.wouldYouRather', descriptionKey: 'gamePicker.wouldYouRatherDesc', icon: GAME_PICKER_ICONS.scale, difficulty: 'easy', duration: '3-5 min', category: 'text' },
  { id: 'story-builder', nameKey: 'gamePicker.storyBuilder', descriptionKey: 'gamePicker.storyBuilderDesc', icon: GAME_PICKER_ICONS.book, difficulty: 'easy', duration: '5-10 min', category: 'text' },
];

// Reflection Games - Mindfulness and self-discovery
export const REFLECTION_GAMES: GameOption[] = [
  { id: 'one-word-checkin', nameKey: 'gamePicker.oneWordCheckIn', descriptionKey: 'gamePicker.oneWordCheckInDesc', icon: GAME_PICKER_ICONS.target, difficulty: 'easy', duration: '1-2 min', category: 'reflection' },
  { id: 'three-word-day', nameKey: 'gamePicker.threeWordDay', descriptionKey: 'gamePicker.threeWordDayDesc', icon: GAME_PICKER_ICONS.sparkles, difficulty: 'easy', duration: '3-5 min', category: 'reflection' },
  { id: 'tiny-win-tracker', nameKey: 'gamePicker.tinyWinTracker', descriptionKey: 'gamePicker.tinyWinTrackerDesc', icon: GAME_PICKER_ICONS.star, difficulty: 'easy', duration: '2-3 min', category: 'reflection' },
  { id: 'emoji-story', nameKey: 'gamePicker.emojiStory', descriptionKey: 'gamePicker.emojiStoryDesc', icon: GAME_PICKER_ICONS.smile, difficulty: 'easy', duration: '2-3 min', category: 'reflection' },
  { id: 'fortune-cookie', nameKey: 'gamePicker.fortuneCookie', descriptionKey: 'gamePicker.fortuneCookieDesc', icon: GAME_PICKER_ICONS.cookie, difficulty: 'easy', duration: '2-3 min', category: 'reflection' },
  { id: 'headline-writer', nameKey: 'gamePicker.headlineWriter', descriptionKey: 'gamePicker.headlineWriterDesc', icon: GAME_PICKER_ICONS.newspaper, difficulty: 'easy', duration: '3-5 min', category: 'reflection' },
  { id: 'values-card-sort', nameKey: 'gamePicker.valuesCardSort', descriptionKey: 'gamePicker.valuesCardSortDesc', icon: GAME_PICKER_ICONS.compass, difficulty: 'medium', duration: '10-15 min', category: 'reflection' },
];

export const GAMES: GameOption[] = [...MUSIC_GAMES, ...TEXT_GAMES, ...REFLECTION_GAMES];
