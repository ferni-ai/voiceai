/**
 * Game Board UI - Visual Game State Display
 *
 * Renders visual representations of active voice games in real time via data channel.
 *
 * @module ui/game-board
 */

import { DURATION, EASING } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { gsap } from '../utils/gsap-setup.js';
import { createLogger } from '../utils/logger.js';
import {
  createCloseIcon,
  createDisconnectIcon,
  createPauseIcon,
  createTrophyIcon,
  createWarningIcon,
  getGameIcon,
} from './game-board/icons.js';
import {
  renderActiveGameBody,
  renderEmptyGameBody,
} from './game-board/render-dispatch.js';
import { getGameBoardStyles } from './game-board/styles-entry.js';
import {
  GAME_BOARD_CONFIG,
  getCompletionMessage,
  getGameName,
  normalizeGameType,
  type GameStartEvent,
  type GameState,
  type GameType,
  type StoryBuilderState,
  type TicTacToeState,
  type TwentyQuestionsState,
  type WordAssociationState,
  type WouldYouRatherState,
} from './game-board/types.js';

export { normalizeGameType };
export type {
  GameType,
  GameState,
  TicTacToeState,
  TwentyQuestionsState,
  WordAssociationState,
  StoryBuilderState,
  WouldYouRatherState,
};

const log = createLogger('GameBoard');

let container: HTMLElement | null = null;
let currentGameType: GameType | null = null;
let isVisible = false;
let isDisconnected = false;
let lastUpdateTimestamp: number | null = null;
let staleCheckInterval: ReturnType<typeof setInterval> | null = null;
let currentTween: gsap.core.Tween | null = null;
let autoHideTimeout: ReturnType<typeof setTimeout> | null = null;

export function initGameBoard(): void {
  if (!document.getElementById('game-board-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'game-board-styles';
    styleEl.textContent = getGameBoardStyles();
    document.head.appendChild(styleEl);
  }

  container = document.createElement('div');
  container.className = 'game-board-container';
  container.setAttribute('role', 'region');
  container.setAttribute('aria-label', t('gameBoard.ariaLabels.gameBoard'));
  container.setAttribute('aria-live', 'polite');
  document.body.appendChild(container);

  document.addEventListener('ferni:game-started', handleGameStarted as EventListener);
  document.addEventListener('ferni:game-state-update', handleGameStateUpdate as EventListener);
  document.addEventListener('ferni:game-ended', handleGameEnded as EventListener);
  document.addEventListener('ferni:disconnected', handleDisconnected);
  document.addEventListener('ferni:connected', handleReconnected);

  staleCheckInterval = setInterval(checkStaleState, 5000);
  log.info('Game board UI initialized');
}

export function destroyGameBoard(): void {
  document.removeEventListener('ferni:game-started', handleGameStarted as EventListener);
  document.removeEventListener('ferni:game-state-update', handleGameStateUpdate as EventListener);
  document.removeEventListener('ferni:game-ended', handleGameEnded as EventListener);
  document.removeEventListener('ferni:disconnected', handleDisconnected);
  document.removeEventListener('ferni:connected', handleReconnected);

  if (currentTween) {
    currentTween.kill();
    currentTween = null;
  }

  if (autoHideTimeout) {
    clearTimeout(autoHideTimeout);
    autoHideTimeout = null;
  }
  if (staleCheckInterval) {
    clearInterval(staleCheckInterval);
    staleCheckInterval = null;
  }

  isDisconnected = false;
  lastUpdateTimestamp = null;
  currentGameType = null;
  isVisible = false;

  container?.remove();
  container = null;
  document.getElementById('game-board-styles')?.remove();

  log.info('Game board UI destroyed');
}

function handleGameStarted(event: CustomEvent<GameStartEvent>): void {
  const { gameType, gameName } = event.detail;
  log.debug({ gameType, gameName }, 'Game started');

  currentGameType = normalizeGameType(gameType);
  lastUpdateTimestamp = Date.now();
  isDisconnected = false;

  container?.classList.remove('disconnected', 'stale');
  removeConnectionBanner();

  if (currentGameType) {
    showBoard();
    renderEmptyState(currentGameType, gameName);
  }
}

function handleGameStateUpdate(event: CustomEvent<GameState>): void {
  const state = event.detail;
  log.debug({ gameType: state.gameType, status: state.status }, 'Game state update');

  const normalizedType = normalizeGameType(state.gameType);
  if (!normalizedType) {
    log.warn({ gameType: state.gameType }, 'Unknown game type received, ignoring update');
    return;
  }

  const normalizedState: GameState = { ...state, gameType: normalizedType };
  lastUpdateTimestamp = Date.now();

  container?.classList.remove('stale');
  removeConnectionBanner();

  if (normalizedState.status === 'completed') {
    renderCompleteState(normalizedState);
    return;
  }

  if (normalizedState.status === 'abandoned') {
    renderAbandonedState(normalizedState);
    return;
  }

  renderGameState(normalizedState);
}

function handleGameEnded(_event: CustomEvent): void {
  log.debug('Game ended');
  hideBoard();
  currentGameType = null;
  lastUpdateTimestamp = null;
}

function handleDisconnected(): void {
  if (!isVisible || !container) return;

  isDisconnected = true;
  container.classList.add('disconnected');
  container.classList.remove('stale');
  showConnectionBanner('error', t('gameBoard.connectionMessages.error'));
  log.warn('Game board: Connection lost');
}

function handleReconnected(): void {
  if (!container) return;

  isDisconnected = false;
  container.classList.remove('disconnected', 'stale');
  removeConnectionBanner();
  log.info('Game board: Connection restored');
}

function checkStaleState(): void {
  if (!isVisible || !lastUpdateTimestamp || isDisconnected) return;

  const timeSinceUpdate = Date.now() - lastUpdateTimestamp;
  if (timeSinceUpdate > GAME_BOARD_CONFIG.staleTimeoutMs) {
    container?.classList.add('stale');
    showConnectionBanner('warning', t('gameBoard.connectionMessages.warning'));
    log.warn({ timeSinceUpdate }, 'Game board: State appears stale');
  }
}

function showConnectionBanner(type: 'error' | 'warning', message: string): void {
  if (!container) return;
  removeConnectionBanner();

  const banner = document.createElement('div');
  banner.className = `game-connection-banner game-connection-banner--${type}`;
  banner.setAttribute('role', 'alert');
  banner.appendChild(type === 'error' ? createDisconnectIcon() : createWarningIcon());

  const text = document.createElement('span');
  text.textContent = message;
  banner.appendChild(text);

  const header = container.querySelector('.game-board-header');
  if (header && header.nextSibling) {
    container.insertBefore(banner, header.nextSibling);
  } else if (header) {
    header.after(banner);
  } else {
    container.prepend(banner);
  }
}

function removeConnectionBanner(): void {
  container?.querySelector('.game-connection-banner')?.remove();
}

function clearContainer(): void {
  if (!container) return;
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
}

function createHeader(title: string, status: string): HTMLElement {
  const header = document.createElement('div');
  header.className = 'game-board-header';

  const titleEl = document.createElement('div');
  titleEl.className = 'game-board-title';

  const icon = getGameIcon(currentGameType);
  if (icon) {
    const iconSpan = document.createElement('span');
    iconSpan.className = 'game-icon';
    iconSpan.appendChild(icon);
    titleEl.appendChild(iconSpan);
  }

  const titleText = document.createElement('span');
  titleText.textContent = title;
  titleEl.appendChild(titleText);

  const statusEl = document.createElement('span');
  statusEl.className = 'game-board-status';
  statusEl.textContent = status;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'game-board-close';
  closeBtn.setAttribute('aria-label', t('gameBoard.closeButton'));
  closeBtn.appendChild(createCloseIcon());
  closeBtn.addEventListener('click', () => {
    hideBoard();
    currentGameType = null;
  });

  header.appendChild(titleEl);
  header.appendChild(statusEl);
  header.appendChild(closeBtn);
  return header;
}

function renderEmptyState(gameType: GameType, gameName: string): void {
  if (!container) return;

  clearContainer();
  container.appendChild(createHeader(gameName, t('gameBoard.statuses.starting')));
  container.appendChild(renderEmptyGameBody(gameType));
}

function renderGameState(state: GameState): void {
  if (!container) return;

  clearContainer();
  const gameName = getGameName(state.gameType);
  const status = state.status === 'active' ? t('gameBoard.statuses.playing') : state.status;
  container.appendChild(createHeader(gameName, status));
  container.appendChild(renderActiveGameBody(state));
}

function scheduleAutoHide(): void {
  if (autoHideTimeout) clearTimeout(autoHideTimeout);
  autoHideTimeout = setTimeout(() => {
    hideBoard();
    currentGameType = null;
    autoHideTimeout = null;
  }, GAME_BOARD_CONFIG.autoHideDelayMs);
}

function renderCompleteState(state: GameState): void {
  if (!container) return;

  clearContainer();
  const gameName = getGameName(state.gameType);
  container.appendChild(createHeader(gameName, t('gameBoard.statuses.complete')));

  const completeEl = document.createElement('div');
  completeEl.className = 'game-complete';
  completeEl.appendChild(createTrophyIcon());

  const textEl = document.createElement('div');
  textEl.className = 'game-complete-text';
  textEl.textContent = getCompletionMessage(state);
  completeEl.appendChild(textEl);

  container.appendChild(completeEl);
  scheduleAutoHide();
}

function renderAbandonedState(state: GameState): void {
  if (!container) return;

  clearContainer();
  const gameName = getGameName(state.gameType);
  container.appendChild(createHeader(gameName, t('gameBoard.statuses.ended')));

  const abandonedEl = document.createElement('div');
  abandonedEl.className = 'game-abandoned';

  const iconContainer = document.createElement('div');
  iconContainer.className = 'game-abandoned-icon';
  const icon = createPauseIcon();
  icon.setAttribute('width', '32');
  icon.setAttribute('height', '32');
  iconContainer.appendChild(icon);
  abandonedEl.appendChild(iconContainer);

  const textEl = document.createElement('div');
  textEl.className = 'game-abandoned-text';
  textEl.textContent = t('gameBoard.abandonedState.title');
  abandonedEl.appendChild(textEl);

  const subtextEl = document.createElement('div');
  subtextEl.className = 'game-abandoned-subtext';
  subtextEl.textContent = t('gameBoard.abandonedState.subtitle');
  abandonedEl.appendChild(subtextEl);

  container.appendChild(abandonedEl);
  scheduleAutoHide();
}

function showBoard(): void {
  if (!container || isVisible) return;

  if (currentTween) {
    currentTween.kill();
    currentTween = null;
  }

  isVisible = true;
  container.classList.add('visible');

  currentTween = gsap.fromTo(
    container,
    { opacity: 0, y: 20, scale: 0.95 },
    {
      opacity: 1,
      y: 0,
      scale: 1,
      duration: DURATION.NORMAL / 1000,
      ease: EASING.SPRING,
      onComplete: () => {
        currentTween = null;
      },
    }
  );

  log.debug('Game board shown');
}

function hideBoard(): void {
  if (!container || !isVisible) return;

  if (currentTween) {
    currentTween.kill();
    currentTween = null;
  }

  currentTween = gsap.to(container, {
    opacity: 0,
    y: 20,
    scale: 0.95,
    duration: DURATION.FAST / 1000,
    ease: 'power2.in',
    onComplete: () => {
      container?.classList.remove('visible');
      isVisible = false;
      currentTween = null;
    },
  });

  log.debug('Game board hidden');
}

export function updateGameState(state: GameState): void {
  if (!container) {
    initGameBoard();
  }

  currentGameType = state.gameType;

  if (!isVisible) {
    showBoard();
  }

  if (state.status === 'completed') {
    renderCompleteState(state);
  } else {
    renderGameState(state);
  }
}

export function isGameBoardVisible(): boolean {
  return isVisible;
}

export function getCurrentGameType(): GameType | null {
  return currentGameType;
}
