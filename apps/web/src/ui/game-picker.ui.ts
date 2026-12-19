/** Game Picker Modal - selects live conversation, reflection, and music games. */
import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { asModalDialog } from '../utils/accessibility.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { showGameStartCallPrompt } from './game-picker-connect.js';
import { startGameSession } from './game-picker/start-game.js';
import { getGamePickerCardsStyles } from './game-picker/styles-cards.js';
import { getGamePickerHelpStyles } from './game-picker/styles-help.js';
import { getGamePickerShellStyles } from './game-picker/styles-shell.js';
import { renderGamePickerModal, renderHelpModalMarkup } from './game-picker/templates.js';
import type { GameOption, GamePickerCssTokens } from './game-picker/types.js';
import { toast } from './whisper.ui.js';

const log = createLogger('GamePicker');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

// Kept inline for design-audit-contrast-batch2.test.ts AA contrast verification
const difficultyColors: Record<string, string> = {
  easy: 'var(--color-accent-text)', // text token: --color-success was 4.1:1 on the zen card
  medium: 'var(--persona-text)',
  hard: 'var(--color-semantic-warning-text)',
};

const GAME_PICKER_CSS_TOKENS: GamePickerCssTokens = {
  cBgElevated: 'var(--color-bg-elevated, #FFFDFB)',
  cBgElevatedAlt: 'var(--color-background-elevated, #FFFDFB)',
  cBorderSubtle: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cTextPrimary: 'var(--color-text-primary, #2C2520)',
  cTextSecondary: 'var(--color-text-secondary, #6B5D52)',
  cTextMuted: 'var(--color-text-muted, #9A8B7A)',
  cBorder: 'var(--color-border, #E8E2DA)',
  cPersonaPrimary: 'var(--persona-primary, #4a6741)',
  cReflectTint: 'rgba(74, 103, 65, 0.08)',
  cReflectBorder: 'rgba(74, 103, 65, 0.15)',
  shadowModal: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs16: '16px',
  fs24: '24px',
  fs28: '28px',
};

class GamePickerUI {
  private container: HTMLElement | null = null;
  private isVisible = false;
  private styleElement: HTMLStyleElement | null = null;

  constructor() {
    this.injectStyles();
  }

  /** Show the game picker modal */
  show(): void {
    if (this.isVisible) return;

    this.cleanup();
    this.container = this.createModal();
    document.body.appendChild(this.container);

    requestAnimationFrame(() => {
      this.container?.classList.add('game-picker--visible');
    });

    this.isVisible = true;
    log.info('🎮 Game picker opened');
  }

  /** Hide the game picker modal */
  hide(): void {
    if (!this.isVisible || !this.container) return;

    this.container.classList.remove('game-picker--visible');

    trackedTimeout(() => {
      this.container?.remove();
      this.container = null;
      this.isVisible = false;
    }, DURATION.SLOW);

    log.info('🎮 Game picker closed');
  }

  private cleanup(): void {
    document.querySelectorAll('.game-picker').forEach((el) => el.remove());
  }

  private createModal(): HTMLElement {
    const modal = document.createElement('div');
    modal.className = 'game-picker';
    asModalDialog(
      modal,
      { label: t('gamePicker.games') },
      () => modal.classList.contains('game-picker--visible'),
      () => this.hide()
    );

    modal.innerHTML = renderGamePickerModal(difficultyColors);
    this.bindEvents(modal);
    return modal;
  }

  private bindEvents(modal: HTMLElement): void {
    modal.querySelector('.game-picker__close')?.addEventListener('click', () => {
      this.hide();
    });

    modal.querySelector('.game-picker__backdrop')?.addEventListener('click', () => {
      this.hide();
    });

    modal.querySelectorAll('.game-picker__tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const category = (tab as HTMLElement).dataset.category;
        if (category) {
          this.switchCategory(modal, category);
        }
      });
    });

    modal.querySelectorAll('.game-card').forEach((card) => {
      card.addEventListener('click', () => {
        const gameId = (card as HTMLElement).dataset.game;
        const gameCategory = (card as HTMLElement).dataset.category;
        if (gameId) {
          void this.startGame(gameId, gameCategory);
        }
      });
    });

    modal.querySelector('.game-picker__help-btn')?.addEventListener('click', () => {
      this.showHelpModal();
    });
  }

  private switchCategory(modal: HTMLElement, category: string): void {
    modal.querySelectorAll('.game-picker__tab').forEach((tab) => {
      tab.classList.toggle(
        'game-picker__tab--active',
        (tab as HTMLElement).dataset.category === category
      );
    });

    modal.querySelectorAll('.game-picker__section').forEach((section) => {
      section.classList.toggle(
        'game-picker__section--active',
        (section as HTMLElement).dataset.section === category
      );
    });

    log.debug({ category }, '🎮 Switched game category');
  }

  private showHelpModal(): void {
    const helpModal = document.createElement('div');
    helpModal.innerHTML = renderHelpModalMarkup();
    document.body.appendChild(helpModal.firstElementChild as HTMLElement);

    const modalEl = document.querySelector('.game-help-modal');
    modalEl?.querySelector('.game-help-modal__close')?.addEventListener('click', () => {
      modalEl.remove();
    });
    modalEl?.querySelector('.game-help-modal__backdrop')?.addEventListener('click', () => {
      modalEl.remove();
    });
  }

  private startGame(gameId: string, category?: string): Promise<void> {
    return startGameSession(gameId, category, {
      getContainer: () => this.container,
      hide: () => this.hide(),
      showStartCallPrompt: (game) => this.showStartCallPrompt(game),
      showError: (msg) => this.showError(msg),
      log,
    });
  }

  private showStartCallPrompt(game: GameOption): void {
    showGameStartCallPrompt(game, {
      container: this.container,
      hide: () => this.hide(),
      startGame: (id, category) => this.startGame(id, category),
      showError: (msg) => this.showError(msg),
    });
  }

  private showError(message: string): void {
    log.debug({ message }, '🎮 Toast: error');
    toast.error(message);
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent =
      getGamePickerShellStyles(GAME_PICKER_CSS_TOKENS) +
      getGamePickerCardsStyles(GAME_PICKER_CSS_TOKENS) +
      getGamePickerHelpStyles(GAME_PICKER_CSS_TOKENS);

    document.head.appendChild(this.styleElement);
  }
}

export const gamePicker = new GamePickerUI();
export function showGamePicker(): void {
  gamePicker.show();
}
export function hideGamePicker(): void {
  gamePicker.hide();
}
