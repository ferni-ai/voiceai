import { t } from '../../i18n/index.js';
import { createBookIcon } from './icons.js';
import type {
  EmojiStoryState,
  HeadlineWriterState,
  OneWordCheckinState,
  ThreeWordDayState,
  ValuesCardSortState,
} from './types.js';

export {
  renderEmptyFortuneCookie,
  renderEmptyTinyWinTracker,
  renderFortuneCookie,
  renderTinyWinTracker,
} from './render-reflection-daily.js';

function createEmptyPromptCard(message: string): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  const prompt = document.createElement('div');
  prompt.className = 'generic-game-prompt';
  prompt.textContent = message;

  wrapper.appendChild(prompt);
  return wrapper;
}

export function renderEmptyThreeWordDay(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.threeWordDayHint'));
}

export function renderThreeWordDay(state: ThreeWordDayState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  if (state.words && state.words.length > 0) {
    const wordsEl = document.createElement('div');
    wordsEl.className = 'word-chain';
    wordsEl.setAttribute('aria-label', t('gameBoard.ariaLabels.wordsDayDescription'));

    state.words.forEach((word, i) => {
      if (i > 0) {
        const arrow = document.createElement('span');
        arrow.className = 'word-chain-arrow';
        arrow.textContent = '·';
        arrow.setAttribute('aria-hidden', 'true');
        wordsEl.appendChild(arrow);
      }

      const wordEl = document.createElement('span');
      wordEl.className = 'word-chain-item';
      if (i === state.words.length - 1) wordEl.classList.add('current');
      wordEl.textContent = word;
      wordsEl.appendChild(wordEl);
    });

    wrapper.appendChild(wordsEl);
  }

  const phaseEl = document.createElement('div');
  phaseEl.className = 'generic-game-status';
  if (state.explorationPhase === 'complete') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.threeWordDayComplete');
  } else if (typeof state.explorationPhase === 'number') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.threeWordDayExploring', {
      phase: state.explorationPhase,
      total: state.words.length,
    });
  } else {
    phaseEl.textContent = t('gameBoard.inProgressMessages.threeWordDayShare');
  }

  wrapper.appendChild(phaseEl);
  return wrapper;
}

export function renderEmptyHeadlineWriter(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.headlineWriterHint'));
}

export function renderHeadlineWriter(state: HeadlineWriterState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'story-container';

  if (state.headlines && state.headlines.length > 0) {
    state.headlines.forEach((headline) => {
      const headlineEl = document.createElement('div');
      headlineEl.className = 'story-chapter';

      const titleEl = document.createElement('strong');
      titleEl.textContent = headline.text;
      headlineEl.appendChild(titleEl);

      if (headline.subheadline) {
        const subEl = document.createElement('div');
        subEl.textContent = headline.subheadline;
        subEl.style.opacity = '0.8';
        subEl.style.marginTop = 'var(--space-xs)';
        headlineEl.appendChild(subEl);
      }

      wrapper.appendChild(headlineEl);
    });
  }

  const phaseEl = document.createElement('div');
  phaseEl.className = 'story-progress';
  phaseEl.appendChild(createBookIcon());

  const statusEl = document.createElement('span');
  statusEl.textContent = state.currentTimeframe
    ? t('gameBoard.inProgressMessages.headlineWriterCurrentTimeframe', {
        timeframe: state.currentTimeframe,
      })
    : t('gameBoard.inProgressMessages.headlineWriterThinking');
  phaseEl.appendChild(statusEl);

  wrapper.appendChild(phaseEl);
  return wrapper;
}

export function renderEmptyEmojiStory(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.emojiStoryHint'));
}

export function renderEmojiStory(state: EmojiStoryState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  if (state.emojis && state.emojis.length > 0) {
    const emojisEl = document.createElement('div');
    emojisEl.className = 'word-chain';
    emojisEl.setAttribute('aria-label', t('gameBoard.ariaLabels.emojisStory'));
    emojisEl.style.fontSize = 'var(--text-xl)';

    state.emojis.forEach((emoji) => {
      const emojiEl = document.createElement('span');
      emojiEl.className = 'word-chain-item';
      emojiEl.textContent = emoji;
      emojiEl.style.background = 'transparent';
      emojisEl.appendChild(emojiEl);
    });

    wrapper.appendChild(emojisEl);
  }

  const phaseEl = document.createElement('div');
  phaseEl.className = 'generic-game-status';
  if (state.currentPhase === 'complete' && state.storyNarrative) {
    phaseEl.textContent = t('gameBoard.inProgressMessages.emojiStoryComplete');
  } else if (state.currentPhase === 'interpreting') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.emojiStoryInterpreting');
  } else {
    phaseEl.textContent = t('gameBoard.inProgressMessages.emojiStoryShare');
  }

  wrapper.appendChild(phaseEl);
  return wrapper;
}

export function renderEmptyValuesCardSort(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.valuesCardSortHint'));
}

export function renderValuesCardSort(state: ValuesCardSortState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  if (state.currentCard) {
    const cardEl = document.createElement('div');
    cardEl.className = 'story-chapter';
    cardEl.style.textAlign = 'center';

    const nameEl = document.createElement('div');
    nameEl.style.fontWeight = '600';
    nameEl.style.fontSize = 'var(--text-lg)';
    nameEl.textContent = state.currentCard.name;
    cardEl.appendChild(nameEl);

    const descEl = document.createElement('div');
    descEl.style.opacity = '0.8';
    descEl.style.marginTop = 'var(--space-sm)';
    descEl.textContent = state.currentCard.description;
    cardEl.appendChild(descEl);

    wrapper.appendChild(cardEl);
  }

  const progressEl = document.createElement('div');
  progressEl.className = 'generic-game-status';
  if (state.phase === 'complete' && state.topFive.length > 0) {
    progressEl.textContent = t('gameBoard.inProgressMessages.valuesCardSortComplete', {
      values: state.topFive.map((v) => v.name).join(', '),
    });
  } else if (state.phase === 'ranking') {
    progressEl.textContent = t('gameBoard.inProgressMessages.valuesCardSortRanking');
  } else if (state.phase === 'narrowing') {
    progressEl.textContent = t('gameBoard.inProgressMessages.valuesCardSortNarrowing', {
      count: state.importantCount,
    });
  } else {
    progressEl.textContent = t('gameBoard.inProgressMessages.valuesCardSortMarked', {
      count: state.importantCount,
    });
  }

  wrapper.appendChild(progressEl);
  return wrapper;
}

export function renderEmptyOneWordCheckin(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.oneWordCheckinHint'));
}

export function renderOneWordCheckin(state: OneWordCheckinState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  if (state.word) {
    const wordEl = document.createElement('div');
    wordEl.className = 'word-chain-item current';
    wordEl.style.fontSize = 'var(--text-xl)';
    wordEl.style.padding = 'var(--space-md) var(--space-lg)';
    wordEl.style.display = 'inline-block';
    wordEl.textContent = state.word;
    wrapper.appendChild(wordEl);
  }

  const phaseEl = document.createElement('div');
  phaseEl.className = 'generic-game-status';
  if (state.phase === 'complete') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.oneWordCheckinComplete');
  } else if (state.phase === 'exploring') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.oneWordCheckinExploring');
  } else {
    phaseEl.textContent = t('gameBoard.inProgressMessages.oneWordCheckinShare');
  }

  wrapper.appendChild(phaseEl);
  return wrapper;
}
