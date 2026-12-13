import { t } from '../../i18n/index.js';
import { createBookIcon } from './icons.js';
import type { StoryBuilderState, WordAssociationState, WouldYouRatherState } from './types.js';

export function renderEmptyWordAssociation(): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'word-chain-container';

  const chain = document.createElement('div');
  chain.className = 'word-chain';
  chain.setAttribute('aria-label', t('gameBoard.ariaLabels.wordChain'));

  const hint = document.createElement('span');
  hint.style.cssText = 'color: var(--color-text-muted); font-size: var(--text-sm);';
  hint.textContent = t('gameBoard.inProgressMessages.wordAssociationHint');
  chain.appendChild(hint);

  const turn = document.createElement('div');
  turn.className = 'word-turn';
  turn.textContent = t('gameBoard.inProgressMessages.wordAssociationWaiting');

  wrapper.appendChild(chain);
  wrapper.appendChild(turn);
  return wrapper;
}

export function renderWordAssociation(state: WordAssociationState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'word-chain-container';

  const chain = document.createElement('div');
  chain.className = 'word-chain';
  chain.setAttribute('aria-label', t('gameBoard.ariaLabels.wordChain'));

  if (state.chain.length === 0) {
    const empty = document.createElement('span');
    empty.style.cssText = 'color: var(--color-text-muted);';
    empty.textContent = t('gameBoard.inProgressMessages.wordAssociationEmpty');
    chain.appendChild(empty);
  } else {
    state.chain.forEach((word, i) => {
      const isCurrent = i === state.chain.length - 1;
      const isUser = i % 2 === 0;

      const wordEl = document.createElement('span');
      wordEl.className = 'word-chain-item';
      if (isCurrent) wordEl.classList.add('current');
      wordEl.classList.add(isUser ? 'player' : 'ai');
      wordEl.setAttribute('aria-label', `${word}${isCurrent ? ' (current)' : ''}`);
      wordEl.textContent = word;
      chain.appendChild(wordEl);

      if (i < state.chain.length - 1) {
        const arrow = document.createElement('span');
        arrow.className = 'word-chain-arrow';
        arrow.textContent = '\u2192';
        chain.appendChild(arrow);
      }
    });
  }

  const turn = document.createElement('div');
  turn.className = 'word-turn';
  turn.setAttribute('aria-live', 'polite');
  const turnText = state.isUserTurn
    ? t('gameBoard.inProgressMessages.wordAssociationTurnYou')
    : t('gameBoard.inProgressMessages.wordAssociationTurnFerni');
  turn.textContent = `${turnText} ${t('gameBoard.inProgressMessages.wordAssociationTurnCount', { count: state.turnCount })}`;

  wrapper.appendChild(chain);
  wrapper.appendChild(turn);
  return wrapper;
}

export function renderEmptyStoryBuilder(): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'story-container';

  const chapter = document.createElement('div');
  chapter.className = 'story-chapter';
  chapter.setAttribute('aria-label', t('gameBoard.ariaLabels.storyContent'));

  const hint = document.createElement('span');
  hint.style.cssText = 'color: var(--color-text-muted);';
  hint.textContent = t('gameBoard.inProgressMessages.storyBuilderHint');
  chapter.appendChild(hint);

  const progress = document.createElement('div');
  progress.className = 'story-progress';
  progress.appendChild(createBookIcon());

  const chapterText = document.createElement('span');
  chapterText.textContent = t('gameBoard.inProgressMessages.storyBuilderDefaultChapter');
  progress.appendChild(chapterText);

  wrapper.appendChild(chapter);
  wrapper.appendChild(progress);
  return wrapper;
}

export function renderStoryBuilder(state: StoryBuilderState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'story-container';

  if (state.title) {
    const titleEl = document.createElement('div');
    titleEl.className = 'story-title';
    titleEl.style.cssText = 'font-weight: 600; margin-bottom: var(--space-sm);';
    titleEl.textContent = state.title;
    wrapper.appendChild(titleEl);
  }

  const chapter = document.createElement('div');
  chapter.className = 'story-chapter';
  chapter.setAttribute('aria-label', t('gameBoard.ariaLabels.currentChapter'));

  const currentText = state.chapters[state.currentChapter - 1] || '';
  if (currentText) {
    chapter.textContent = currentText;
  } else {
    const empty = document.createElement('span');
    empty.style.cssText = 'color: var(--color-text-muted);';
    empty.textContent = t('gameBoard.inProgressMessages.storyBuilderEmpty');
    chapter.appendChild(empty);
  }

  const progress = document.createElement('div');
  progress.className = 'story-progress';
  progress.appendChild(createBookIcon());

  const chapterText = document.createElement('span');
  const chapterDisplay = state.genre
    ? t('gameBoard.inProgressMessages.storyBuilderChapterWithGenre', {
        chapter: state.currentChapter,
        genre: state.genre,
      })
    : t('gameBoard.inProgressMessages.storyBuilderChapter', { chapter: state.currentChapter });
  chapterText.textContent = chapterDisplay;
  progress.appendChild(chapterText);

  const turn = document.createElement('div');
  turn.className = 'word-turn';
  turn.setAttribute('aria-live', 'polite');
  turn.textContent = state.isUserTurn
    ? t('gameBoard.inProgressMessages.storyBuilderTurnYou')
    : t('gameBoard.inProgressMessages.storyBuilderTurnFerni');

  wrapper.appendChild(chapter);
  wrapper.appendChild(progress);
  wrapper.appendChild(turn);
  return wrapper;
}

export function renderEmptyWouldYouRather(): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'wyr-container';

  const options = document.createElement('div');
  options.className = 'wyr-options';
  options.setAttribute('aria-label', 'Options');

  const optionA = document.createElement('div');
  optionA.className = 'wyr-option';
  const hintA = document.createElement('span');
  hintA.style.cssText = 'color: var(--color-text-muted);';
  hintA.textContent = t('gameBoard.inProgressMessages.wouldYouRatherOptionA');
  optionA.appendChild(hintA);

  const or = document.createElement('div');
  or.className = 'wyr-or';
  or.textContent = t('gameBoard.inProgressMessages.wouldYouRatherOr');

  const optionB = document.createElement('div');
  optionB.className = 'wyr-option';
  const hintB = document.createElement('span');
  hintB.style.cssText = 'color: var(--color-text-muted);';
  hintB.textContent = t('gameBoard.inProgressMessages.wouldYouRatherOptionB');
  optionB.appendChild(hintB);

  options.appendChild(optionA);
  options.appendChild(or);
  options.appendChild(optionB);

  const round = document.createElement('div');
  round.className = 'wyr-round';
  round.textContent = t('gameBoard.inProgressMessages.wouldYouRatherWaiting');

  wrapper.appendChild(options);
  wrapper.appendChild(round);
  return wrapper;
}

export function renderWouldYouRather(state: WouldYouRatherState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'wyr-container';

  const question = state.currentQuestion;
  if (!question) {
    return renderEmptyWouldYouRather();
  }

  const options = document.createElement('div');
  options.className = 'wyr-options';
  options.setAttribute('aria-label', t('gameBoard.ariaLabels.wouldYouRatherOptions'));

  const optionA = document.createElement('div');
  optionA.className = 'wyr-option';
  optionA.setAttribute('aria-label', `Option A: ${question.optionA}`);
  optionA.textContent = question.optionA;

  const or = document.createElement('div');
  or.className = 'wyr-or';
  or.textContent = t('gameBoard.inProgressMessages.wouldYouRatherOr');

  const optionB = document.createElement('div');
  optionB.className = 'wyr-option';
  optionB.setAttribute('aria-label', `Option B: ${question.optionB}`);
  optionB.textContent = question.optionB;

  options.appendChild(optionA);
  options.appendChild(or);
  options.appendChild(optionB);

  const round = document.createElement('div');
  round.className = 'wyr-round';
  round.setAttribute('aria-live', 'polite');
  round.textContent = t('gameBoard.inProgressMessages.wouldYouRatherRound', {
    round: state.roundNumber,
  });

  wrapper.appendChild(options);
  wrapper.appendChild(round);
  return wrapper;
}
