/**
 * Pure game-type normalization shared by `game-board.ui.ts` and
 * `agent-ack-handlers.ts` without pulling the 2,500-line game board UI into
 * the data-message handler chunk.
 *
 * @module ui/game-type
 */

export type GameType =
  | 'tic-tac-toe'
  | '20-questions'
  | 'word-association'
  | 'story-builder'
  | 'would-you-rather'
  | 'three-word-day'
  | 'headline-writer'
  | 'emoji-story'
  | 'values-card-sort'
  | 'one-word-checkin'
  | 'tiny-win-tracker'
  | 'fortune-cookie';

const GAME_TYPE_MAP: Record<string, GameType> = {
  'tic-tac-toe': 'tic-tac-toe',
  tictactoe: 'tic-tac-toe',
  '20-questions': '20-questions',
  'twenty-questions': '20-questions',
  twentyquestions: '20-questions',
  'word-association': 'word-association',
  wordassociation: 'word-association',
  'story-builder': 'story-builder',
  storybuilder: 'story-builder',
  'would-you-rather': 'would-you-rather',
  wouldyourather: 'would-you-rather',
  'three-word-day': 'three-word-day',
  threewordday: 'three-word-day',
  'headline-writer': 'headline-writer',
  headlinewriter: 'headline-writer',
  'emoji-story': 'emoji-story',
  emojistory: 'emoji-story',
  'values-card-sort': 'values-card-sort',
  valuescardsort: 'values-card-sort',
  'one-word-checkin': 'one-word-checkin',
  onewordcheckin: 'one-word-checkin',
  'tiny-win-tracker': 'tiny-win-tracker',
  tinywintracker: 'tiny-win-tracker',
  'fortune-cookie': 'fortune-cookie',
  fortunecookie: 'fortune-cookie',
};

export function normalizeGameType(type: string): GameType | null {
  return GAME_TYPE_MAP[type.toLowerCase()] ?? null;
}
