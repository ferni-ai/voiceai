import { t } from '../../i18n/index.js';

export type TicTacToePlayer = 'X' | 'O';
export type TicTacToeBoard = (TicTacToePlayer | null)[];

export interface TicTacToeState {
  board: TicTacToeBoard;
  currentPlayer: TicTacToePlayer;
  userSymbol: TicTacToePlayer;
  aiSymbol: TicTacToePlayer;
  winner: TicTacToePlayer | 'draw' | null;
  moveHistory: number[];
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface TwentyQuestionsState {
  secretThing?: string;
  category?: string;
  questionsAsked: string[];
  answers: Array<'yes' | 'no' | 'maybe'>;
  questionNumber: number;
  guessedCorrectly: boolean | null;
  maxQuestions?: number;
}

export interface WordAssociationState {
  chain: string[];
  currentWord: string;
  isUserTurn: boolean;
  turnCount: number;
  lastValidWord?: string;
  invalidAttempts?: number;
}

export interface StoryBuilderState {
  title?: string;
  chapters: string[];
  currentChapter: number;
  isUserTurn: boolean;
  genre?: string;
}

export interface WouldYouRatherState {
  currentQuestion?: {
    optionA: string;
    optionB: string;
  };
  roundNumber: number;
  userChoices: string[];
  aiChoices: string[];
}

export interface ThreeWordDayState {
  promptType: 'day' | 'mood' | 'week' | 'moment' | 'year' | 'custom';
  words: string[];
  explorationPhase: number | 'complete';
  insights: string[];
  concluded: boolean;
}

export interface HeadlineWriterState {
  phase: 'prompt' | 'writing' | 'subheadline' | 'reflection' | 'another' | 'complete';
  currentTimeframe: string;
  headlines: Array<{ text: string; timeframe: string; subheadline?: string }>;
  round: number;
}

export interface EmojiStoryState {
  emojis: string[];
  meanings: string[];
  currentPhase: 'collecting' | 'interpreting' | 'complete';
  storyNarrative?: string;
}

export interface ValuesCardSortState {
  phase: 'intro' | 'sorting' | 'narrowing' | 'ranking' | 'reflection' | 'complete';
  currentCard?: { name: string; description: string };
  importantCount: number;
  topFive: Array<{ name: string }>;
}

export interface OneWordCheckinState {
  word?: string;
  followUpQuestion?: string;
  reflection?: string;
  phase: 'asking' | 'exploring' | 'complete';
}

export interface TinyWinTrackerState {
  wins: string[];
  currentWin?: string;
  celebrationMessage?: string;
  phase: 'capturing' | 'celebrating' | 'complete';
}

export interface FortuneCookieState {
  fortune?: string;
  reflection?: string;
  phase: 'presenting' | 'reflecting' | 'complete';
}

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

export interface GameState {
  gameType: GameType;
  status: 'active' | 'completed' | 'abandoned';
  startedAt: string;
  lastActivityAt: string;
  gameData:
    | TicTacToeState
    | TwentyQuestionsState
    | WordAssociationState
    | StoryBuilderState
    | WouldYouRatherState
    | ThreeWordDayState
    | HeadlineWriterState
    | EmojiStoryState
    | ValuesCardSortState
    | OneWordCheckinState
    | TinyWinTrackerState
    | FortuneCookieState;
}

export interface GameStartEvent {
  gameId: string;
  gameType: string;
  gameName: string;
  category?: string;
}

export const GAME_BOARD_CONFIG = {
  autoHideDelayMs: 5000,
  staleTimeoutMs: 10000,
  defaultMaxQuestions: 20,
  ticTacToeGridSize: 9,
};

export function normalizeGameType(type: string): GameType | null {
  const lowered = type.toLowerCase();
  const mapping: Record<string, GameType> = {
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

  return mapping[lowered] || null;
}

export function getGameName(gameType: GameType): string {
  const names: Record<GameType, string> = {
    'tic-tac-toe': t('gameBoard.gameNames.ticTacToe'),
    '20-questions': t('gameBoard.gameNames.twentyQuestions'),
    'word-association': t('gameBoard.gameNames.wordAssociation'),
    'story-builder': t('gameBoard.gameNames.storyBuilder'),
    'would-you-rather': t('gameBoard.gameNames.wouldYouRather'),
    'three-word-day': t('gameBoard.gameNames.threeWordDay'),
    'headline-writer': t('gameBoard.gameNames.headlineWriter'),
    'emoji-story': t('gameBoard.gameNames.emojiStory'),
    'values-card-sort': t('gameBoard.gameNames.valuesCardSort'),
    'one-word-checkin': t('gameBoard.gameNames.oneWordCheckin'),
    'tiny-win-tracker': t('gameBoard.gameNames.tinyWinTracker'),
    'fortune-cookie': t('gameBoard.gameNames.fortuneCookie'),
  };
  return names[gameType] || gameType;
}

export function getCompletionMessage(state: GameState): string {
  switch (state.gameType) {
    case 'tic-tac-toe': {
      const tttState = state.gameData as TicTacToeState;
      if (tttState.winner === 'draw') return t('gameBoard.completionMessages.ticTacToeDraw');
      if (tttState.winner === tttState.userSymbol)
        return t('gameBoard.completionMessages.ticTacToeWin');
      return t('gameBoard.completionMessages.ticTacToeLose');
    }
    case '20-questions': {
      const twentyQ = state.gameData as TwentyQuestionsState;
      return twentyQ.guessedCorrectly
        ? t('gameBoard.completionMessages.twentyQuestionsWin')
        : t('gameBoard.completionMessages.twentyQuestionsLose');
    }
    case 'word-association': {
      const wordState = state.gameData as WordAssociationState;
      const chainLength = wordState.chain?.length || 0;
      return chainLength > 5
        ? t('gameBoard.completionMessages.wordAssociationLong', { count: chainLength })
        : t('gameBoard.completionMessages.wordAssociationShort');
    }
    case 'story-builder': {
      const storyState = state.gameData as StoryBuilderState;
      const chapters = storyState.chapters?.length || 0;
      return chapters > 3
        ? t('gameBoard.completionMessages.storyBuilderLong')
        : t('gameBoard.completionMessages.storyBuilderShort');
    }
    case 'would-you-rather': {
      const wyrState = state.gameData as WouldYouRatherState;
      const rounds = wyrState.roundNumber || 0;
      return rounds > 5
        ? t('gameBoard.completionMessages.wouldYouRatherLong')
        : t('gameBoard.completionMessages.wouldYouRatherShort');
    }
    case 'three-word-day':
      return t('gameBoard.completionMessages.threeWordDay');
    case 'headline-writer':
      return t('gameBoard.completionMessages.headlineWriter');
    case 'emoji-story':
      return t('gameBoard.completionMessages.emojiStory');
    case 'values-card-sort': {
      const valuesState = state.gameData as ValuesCardSortState;
      const topFive = valuesState.topFive?.length || 0;
      return topFive >= 5
        ? t('gameBoard.completionMessages.valuesCardSortLong')
        : t('gameBoard.completionMessages.valuesCardSortShort');
    }
    case 'one-word-checkin':
      return t('gameBoard.completionMessages.oneWordCheckin');
    case 'tiny-win-tracker': {
      const winsState = state.gameData as TinyWinTrackerState;
      const wins = winsState.wins?.length || 0;
      return wins > 0
        ? t('gameBoard.completionMessages.tinyWinTrackerMultiple', { wins })
        : t('gameBoard.completionMessages.tinyWinTrackerDefault');
    }
    case 'fortune-cookie':
      return t('gameBoard.completionMessages.fortuneCookie');
    default:
      return t('gameBoard.completionMessages.gameDefault');
  }
}
