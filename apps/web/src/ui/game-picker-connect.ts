/** Connect-to-play inline prompt & styles for Game Picker when not in a call. */

import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('GamePicker');

export interface StartCallPromptGame {
  id: string;
  category: string;
  nameKey: string;
}

export interface StartCallPromptCallbacks {
  container: HTMLElement | null;
  hide: () => void;
  startGame: (gameId: string, category: string) => Promise<void>;
  showError: (message: string) => void;
}

export function showGameStartCallPrompt(
  game: StartCallPromptGame,
  callbacks: StartCallPromptCallbacks
): void {
  const banner = callbacks.container?.querySelector<HTMLElement>('.game-picker__connect-banner');
  if (!banner) {
    callbacks.showError(t('gamePicker.connectFirst'));
    return;
  }

  const gameName = t(game.nameKey);
  banner.hidden = false;
  banner.innerHTML = `
    <p class="game-picker__connect-text">${t('gamePicker.connectFirst')}</p>
    <div class="game-picker__connect-actions">
      <button type="button" class="game-picker__connect-start" data-action="start-call-and-play">
        ${t('gamePicker.startCallAndPlay')}
      </button>
      <button type="button" class="game-picker__connect-cancel" data-action="dismiss-connect">
        ${t('gamePicker.notNow')}
      </button>
    </div>
  `;

  banner.querySelector('[data-action="dismiss-connect"]')?.addEventListener('click', () => {
    banner.hidden = true;
    banner.innerHTML = '';
  });

  banner.querySelector('[data-action="start-call-and-play"]')?.addEventListener('click', () => {
    callbacks.hide();
    const onConnected = () => {
      clearTimeout(timeoutId);
      void callbacks.startGame(game.id, game.category);
    };
    const timeoutId = setTimeout(() => {
      document.removeEventListener('ferni:connected', onConnected);
    }, 30_000);
    document.addEventListener('ferni:connected', onConnected, { once: true });
    log.info({ gameId: game.id, gameName }, 'Starting call to play game');
    window.dispatchEvent(
      new CustomEvent('ferni:start-conversation', {
        detail: { personaId: 'ferni', gameId: game.id, gameCategory: game.category },
      })
    );
  });
}

export const GAME_PICKER_CONNECT_STYLES = `
      .game-picker__connect-banner {
        margin: 0 var(--space-4) var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-radius: var(--radius-lg);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-medium);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .game-picker__connect-banner[hidden] { display: none; }

      .game-picker__connect-text {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .game-picker__connect-actions {
        display: flex;
        gap: var(--space-2);
        flex-wrap: wrap;
      }

      .game-picker__connect-start {
        min-height: var(--tap-target-min, 44px);
        padding: var(--space-2) var(--space-4);
        border: none;
        border-radius: var(--radius-full);
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        cursor: pointer;
      }

      .game-picker__connect-cancel {
        min-height: var(--tap-target-min, 44px);
        padding: var(--space-2) var(--space-4);
        border: 1px solid var(--color-border-medium);
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--color-text-secondary);
        font-size: var(--text-sm);
        cursor: pointer;
      }
`;
