import { t } from '../../i18n/index.js';
import {
  createCheckIcon,
  createCloseIcon,
  createOIcon,
  createQuestionIcon,
  createXIcon,
} from './icons.js';
import {
  GAME_BOARD_CONFIG,
  type TicTacToeState,
  type TwentyQuestionsState,
} from './types.js';

export {
  renderEmptyStoryBuilder,
  renderEmptyWordAssociation,
  renderEmptyWouldYouRather,
  renderStoryBuilder,
  renderWordAssociation,
  renderWouldYouRather,
} from './render-classic-words.js';

export function renderEmptyTicTacToe(): HTMLElement {
  const wrapper = document.createElement('div');
  const grid = document.createElement('div');
  grid.className = 'ttt-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', t('gameBoard.ariaLabels.ticTacToeBoard'));

  for (let i = 0; i < GAME_BOARD_CONFIG.ticTacToeGridSize; i++) {
    const cell = document.createElement('div');
    cell.className = 'ttt-cell';
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-label', `Cell ${i + 1}, empty`);
    grid.appendChild(cell);
  }

  const turn = document.createElement('div');
  turn.className = 'ttt-turn-indicator';
  turn.textContent = t('gameBoard.inProgressMessages.ticTacToeWaiting');

  wrapper.appendChild(grid);
  wrapper.appendChild(turn);
  return wrapper;
}

export function renderTicTacToe(state: TicTacToeState): HTMLElement {
  const wrapper = document.createElement('div');
  const winningCells = getWinningCells(state);

  const grid = document.createElement('div');
  grid.className = 'ttt-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', t('gameBoard.ariaLabels.ticTacToeBoard'));

  state.board.forEach((cell, i) => {
    const isWinning = winningCells.includes(i);
    const cellEl = document.createElement('div');
    cellEl.className = 'ttt-cell';
    if (cell) cellEl.classList.add(cell.toLowerCase());
    if (isWinning) cellEl.classList.add('winning');
    cellEl.setAttribute('role', 'gridcell');

    const label = cell
      ? `Cell ${i + 1}, ${cell === state.userSymbol ? 'your' : "Ferni's"} ${cell}`
      : `Cell ${i + 1}, empty`;
    cellEl.setAttribute('aria-label', label);

    if (cell === 'X') {
      cellEl.appendChild(createXIcon());
    } else if (cell === 'O') {
      cellEl.appendChild(createOIcon());
    }

    grid.appendChild(cellEl);
  });

  const turn = document.createElement('div');
  turn.className = 'ttt-turn-indicator';
  turn.setAttribute('aria-live', 'polite');

  if (state.winner) {
    if (state.winner === 'draw') {
      turn.textContent = t('gameBoard.inProgressMessages.ticTacToeDraw');
    } else if (state.winner === state.userSymbol) {
      turn.textContent = t('gameBoard.inProgressMessages.ticTacToeWin');
    } else {
      turn.textContent = t('gameBoard.inProgressMessages.ticTacToeLose');
    }
  } else {
    const strong = document.createElement('strong');
    strong.textContent =
      state.currentPlayer === state.userSymbol
        ? t('gameBoard.inProgressMessages.ticTacToeTurnYou')
        : t('gameBoard.inProgressMessages.ticTacToeTurnFerni');
    turn.appendChild(strong);
  }

  wrapper.appendChild(grid);
  wrapper.appendChild(turn);
  return wrapper;
}

function getWinningCells(state: TicTacToeState): number[] {
  if (!state.winner || state.winner === 'draw') return [];

  const winPatterns: [number, number, number][] = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];

  for (const pattern of winPatterns) {
    const [a, b, c] = pattern;
    if (state.board[a] && state.board[a] === state.board[b] && state.board[a] === state.board[c]) {
      return pattern;
    }
  }

  return [];
}

export function renderEmpty20Questions(): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'twenty-q-container';

  const progress = document.createElement('div');
  progress.className = 'twenty-q-progress';

  const progressBar = document.createElement('div');
  progressBar.className = 'twenty-q-progress-bar';

  const progressFill = document.createElement('div');
  progressFill.className = 'twenty-q-progress-fill';
  progressFill.style.width = '0%';
  progressBar.appendChild(progressFill);

  const count = document.createElement('span');
  count.className = 'twenty-q-count';
  count.textContent = `0/${GAME_BOARD_CONFIG.defaultMaxQuestions}`;

  progress.appendChild(progressBar);
  progress.appendChild(count);

  const history = document.createElement('div');
  history.className = 'twenty-q-history';
  history.setAttribute('aria-label', t('gameBoard.ariaLabels.answerHistory'));

  const hint = document.createElement('span');
  hint.style.cssText = 'color: var(--color-text-muted); font-size: var(--text-sm);';
  hint.textContent = t('gameBoard.inProgressMessages.twentyQuestionsHint');
  history.appendChild(hint);

  wrapper.appendChild(progress);
  wrapper.appendChild(history);
  return wrapper;
}

export function render20Questions(state: TwentyQuestionsState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'twenty-q-container';

  const maxQ = state.maxQuestions || GAME_BOARD_CONFIG.defaultMaxQuestions;
  const progressPercent = (state.questionNumber / maxQ) * 100;

  const progress = document.createElement('div');
  progress.className = 'twenty-q-progress';
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-valuenow', String(state.questionNumber));
  progress.setAttribute('aria-valuemin', '0');
  progress.setAttribute('aria-valuemax', String(maxQ));

  const progressBar = document.createElement('div');
  progressBar.className = 'twenty-q-progress-bar';

  const progressFill = document.createElement('div');
  progressFill.className = 'twenty-q-progress-fill';
  progressFill.style.width = `${progressPercent}%`;
  progressBar.appendChild(progressFill);

  const count = document.createElement('span');
  count.className = 'twenty-q-count';
  count.textContent = `${state.questionNumber}/${maxQ}`;

  progress.appendChild(progressBar);
  progress.appendChild(count);

  const history = document.createElement('div');
  history.className = 'twenty-q-history';
  history.setAttribute('aria-label', t('gameBoard.ariaLabels.answerHistory'));

  if (state.answers.length === 0) {
    const empty = document.createElement('span');
    empty.style.cssText = 'color: var(--color-text-muted);';
    empty.textContent = t('gameBoard.inProgressMessages.twentyQuestionsNoAnswers');
    history.appendChild(empty);
  } else {
    state.answers.forEach((answer, i) => {
      const question = state.questionsAsked[i];
      const answerEl = document.createElement('div');
      answerEl.className = `twenty-q-answer ${answer}`;
      answerEl.title = question || '';
      answerEl.setAttribute('aria-label', `Question ${i + 1}: ${answer}`);

      if (answer === 'yes') {
        answerEl.appendChild(createCheckIcon());
      } else if (answer === 'no') {
        answerEl.appendChild(createCloseIcon());
      } else {
        answerEl.appendChild(createQuestionIcon());
      }

      const shortQ =
        question && question.length > 30 ? question.slice(0, 30) + '...' : question || '';
      const textSpan = document.createElement('span');
      textSpan.textContent = shortQ;
      answerEl.appendChild(textSpan);

      history.appendChild(answerEl);
    });
  }

  wrapper.appendChild(progress);
  wrapper.appendChild(history);
  return wrapper;
}
