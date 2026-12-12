import {
  render20Questions,
  renderEmpty20Questions,
  renderEmptyStoryBuilder,
  renderEmptyTicTacToe,
  renderEmptyWordAssociation,
  renderEmptyWouldYouRather,
  renderStoryBuilder,
  renderTicTacToe,
  renderWordAssociation,
  renderWouldYouRather,
} from './render-classic.js';
import {
  renderEmojiStory,
  renderEmptyEmojiStory,
  renderEmptyFortuneCookie,
  renderEmptyHeadlineWriter,
  renderEmptyOneWordCheckin,
  renderEmptyThreeWordDay,
  renderEmptyTinyWinTracker,
  renderEmptyValuesCardSort,
  renderFortuneCookie,
  renderHeadlineWriter,
  renderOneWordCheckin,
  renderThreeWordDay,
  renderTinyWinTracker,
  renderValuesCardSort,
} from './render-reflection.js';
import type {
  EmojiStoryState,
  FortuneCookieState,
  GameState,
  GameType,
  HeadlineWriterState,
  OneWordCheckinState,
  StoryBuilderState,
  ThreeWordDayState,
  TicTacToeState,
  TinyWinTrackerState,
  TwentyQuestionsState,
  ValuesCardSortState,
  WordAssociationState,
  WouldYouRatherState,
} from './types.js';

const EMPTY_RENDERERS: Record<GameType, () => HTMLElement> = {
  'tic-tac-toe': renderEmptyTicTacToe,
  '20-questions': renderEmpty20Questions,
  'word-association': renderEmptyWordAssociation,
  'story-builder': renderEmptyStoryBuilder,
  'would-you-rather': renderEmptyWouldYouRather,
  'three-word-day': renderEmptyThreeWordDay,
  'headline-writer': renderEmptyHeadlineWriter,
  'emoji-story': renderEmptyEmojiStory,
  'values-card-sort': renderEmptyValuesCardSort,
  'one-word-checkin': renderEmptyOneWordCheckin,
  'tiny-win-tracker': renderEmptyTinyWinTracker,
  'fortune-cookie': renderEmptyFortuneCookie,
};

export function renderEmptyGameBody(gameType: GameType): HTMLElement {
  return EMPTY_RENDERERS[gameType]();
}

export function renderActiveGameBody(state: GameState): HTMLElement {
  switch (state.gameType) {
    case 'tic-tac-toe':
      return renderTicTacToe(state.gameData as TicTacToeState);
    case '20-questions':
      return render20Questions(state.gameData as TwentyQuestionsState);
    case 'word-association':
      return renderWordAssociation(state.gameData as WordAssociationState);
    case 'story-builder':
      return renderStoryBuilder(state.gameData as StoryBuilderState);
    case 'would-you-rather':
      return renderWouldYouRather(state.gameData as WouldYouRatherState);
    case 'three-word-day':
      return renderThreeWordDay(state.gameData as ThreeWordDayState);
    case 'headline-writer':
      return renderHeadlineWriter(state.gameData as HeadlineWriterState);
    case 'emoji-story':
      return renderEmojiStory(state.gameData as EmojiStoryState);
    case 'values-card-sort':
      return renderValuesCardSort(state.gameData as ValuesCardSortState);
    case 'one-word-checkin':
      return renderOneWordCheckin(state.gameData as OneWordCheckinState);
    case 'tiny-win-tracker':
      return renderTinyWinTracker(state.gameData as TinyWinTrackerState);
    case 'fortune-cookie':
      return renderFortuneCookie(state.gameData as FortuneCookieState);
  }
}
