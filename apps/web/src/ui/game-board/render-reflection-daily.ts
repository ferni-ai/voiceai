import { t } from '../../i18n/index.js';
import { createStarIcon } from './icons.js';
import type { FortuneCookieState, TinyWinTrackerState } from './types.js';

function createEmptyPromptCard(message: string): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';

  const prompt = document.createElement('div');
  prompt.className = 'generic-game-prompt';
  prompt.textContent = message;

  wrapper.appendChild(prompt);
  return wrapper;
}

export function renderEmptyTinyWinTracker(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.tinyWinTrackerHint'));
}

export function renderTinyWinTracker(state: TinyWinTrackerState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'story-container';

  if (state.wins && state.wins.length > 0) {
    state.wins.forEach((win) => {
      const winEl = document.createElement('div');
      winEl.className = 'story-chapter';

      const starEl = createStarIcon();
      starEl.style.width = '16px';
      starEl.style.height = '16px';
      starEl.style.display = 'inline-block';
      starEl.style.verticalAlign = 'middle';
      starEl.style.marginRight = 'var(--space-sm)';
      starEl.style.color = 'var(--color-semantic-success)';
      winEl.appendChild(starEl);

      const textEl = document.createElement('span');
      textEl.textContent = win;
      winEl.appendChild(textEl);

      wrapper.appendChild(winEl);
    });
  }

  const statusEl = document.createElement('div');
  statusEl.className = 'generic-game-status';
  if (state.celebrationMessage) {
    statusEl.textContent = state.celebrationMessage;
  } else if (state.phase === 'celebrating') {
    statusEl.textContent = t('gameBoard.inProgressMessages.tinyWinTrackerCelebrating');
  } else {
    statusEl.textContent = t('gameBoard.inProgressMessages.tinyWinTrackerCaptured', {
      count: state.wins?.length || 0,
    });
  }

  wrapper.appendChild(statusEl);
  return wrapper;
}

export function renderEmptyFortuneCookie(): HTMLElement {
  return createEmptyPromptCard(t('gameBoard.inProgressMessages.fortuneCookieHint'));
}

export function renderFortuneCookie(state: FortuneCookieState): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'generic-game-container';
  wrapper.style.textAlign = 'center';

  if (state.fortune) {
    const fortuneEl = document.createElement('div');
    fortuneEl.className = 'story-chapter';
    fortuneEl.style.fontStyle = 'italic';
    fortuneEl.style.fontSize = 'var(--text-md)';
    fortuneEl.textContent = t('gameBoard.inProgressMessages.fortuneCookieFortuneText', {
      fortune: state.fortune,
    });
    wrapper.appendChild(fortuneEl);
  }

  const phaseEl = document.createElement('div');
  phaseEl.className = 'generic-game-status';
  if (state.phase === 'complete') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.fortuneCookieComplete');
  } else if (state.phase === 'reflecting') {
    phaseEl.textContent = t('gameBoard.inProgressMessages.fortuneCookieReflecting');
  } else {
    phaseEl.textContent = t('gameBoard.inProgressMessages.fortuneCookieReceiving');
  }

  wrapper.appendChild(phaseEl);
  return wrapper;
}
