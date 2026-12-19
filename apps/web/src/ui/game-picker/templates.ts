import { t } from '../../i18n/index.js';
import { contentIcon } from '../icons/content-icons.js';
import { GAME_PICKER_ICONS, MUSIC_GAMES, REFLECTION_GAMES, TEXT_GAMES } from './catalog.js';
import type { GameOption } from './types.js';

function renderGameCard(
  game: GameOption,
  index: number,
  difficultyColors: Record<string, string>
): string {
  const gameName = t(game.nameKey);
  const gameDesc = t(game.descriptionKey);

  return `
      <button class="game-card" data-game="${game.id}" data-category="${game.category}" style="animation-delay: ${index * 50}ms">
        <div class="game-card__icon">${game.icon}</div>
        <div class="game-card__info">
          <h3 class="game-card__name">${gameName}</h3>
          <p class="game-card__description">${gameDesc}</p>
          <div class="game-card__meta">
            <span class="game-card__difficulty" style="color: ${difficultyColors[game.difficulty]}">
              ${game.difficulty}
            </span>
            <span class="game-card__duration">${game.duration}</span>
          </div>
        </div>
        <div class="game-card__arrow">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        </div>
      </button>
    `;
}

export function renderGamePickerModal(difficultyColors: Record<string, string>): string {
  return `
      <div class="game-picker__backdrop"></div>
      <div class="game-picker__content">
        <header class="game-picker__header">
          <span class="game-picker__eyebrow">${t('gamePicker.letsPlay')}</span>
          <h2 class="game-picker__title">${t('gamePicker.games')}</h2>
          <p class="game-picker__subtitle">${t('gamePicker.pickAGame')}</p>
          <button class="game-picker__close" aria-label="${t('common.close')}">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </header>
        
        <!-- Category Tabs -->
        <div class="game-picker__tabs">
          <button class="game-picker__tab game-picker__tab--active" data-category="text">
            ${GAME_PICKER_ICONS.gamepad}
            <span>${t('accessibility.fun')}</span>
          </button>
          <button class="game-picker__tab" data-category="reflection">
            ${GAME_PICKER_ICONS.heart}
            <span>${t('accessibility.reflect')}</span>
          </button>
          <button class="game-picker__tab" data-category="music">
            ${GAME_PICKER_ICONS.music}
            <span>${t('accessibility.music')}</span>
          </button>
        </div>

        <div class="game-picker__connect-banner" hidden role="status" aria-live="polite"></div>

        <div class="game-picker__games">
          <!-- Text Games Section (default live tab) -->
          <div class="game-picker__section game-picker__section--active" data-section="text">
            ${TEXT_GAMES.map((game, index) => renderGameCard(game, index, difficultyColors)).join('')}
          </div>

          <!-- Reflection Games Section -->
          <div class="game-picker__section" data-section="reflection">
            <div class="game-picker__reflection-notice">
              <p>${t('gamePicker.reflectionNotice')}</p>
            </div>
            ${REFLECTION_GAMES.map((game, index) => renderGameCard(game, index, difficultyColors)).join('')}
          </div>

          <!-- Music Games Section -->
          <div class="game-picker__section" data-section="music">
            ${MUSIC_GAMES.map((game, index) => renderGameCard(game, index, difficultyColors)).join('')}
          </div>

        </div>
        
        <footer class="game-picker__footer">
          <p>${t('gamePicker.footerHint')}</p>
          <button class="game-picker__help-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            ${t('accessibility.howToPlay')}
          </button>
        </footer>
      </div>
    `;
}

export function renderHelpModalMarkup(): string {
  const ICONS = GAME_PICKER_ICONS;
  return `
      <div class="game-help-modal">
        <div class="game-help-modal__backdrop"></div>
        <div class="game-help-modal__content">
          <button class="game-help-modal__close" aria-label="${t('common.close')}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
          <h2 class="game-help-modal__title">
            <span class="game-help-modal__icon">${ICONS.gamepad}</span>
            ${t('gamePicker.howToPlayGames')}
          </h2>

          <h3 class="game-help-category">${contentIcon('music', 16)} ${t('gamePicker.musicGames')}</h3>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.music}</span> ${t('gamePicker.nameThatTune')}</h3>
            <p>${t('gamePicker.nameThatTuneHelp')}</p>
            <ul>${['gamePicker.nameThatTuneHint1', 'gamePicker.nameThatTuneHint2', 'gamePicker.nameThatTuneHint3'].map((k) => `<li>${t(k)}</li>`).join('')}</ul>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.mic}</span> ${t('gamePicker.finishTheLyric')}</h3>
            <p>${t('gamePicker.finishTheLyricHelp')}</p>
            <ul>${['gamePicker.finishTheLyricHint1', 'gamePicker.finishTheLyricHint2'].map((k) => `<li>${t(k)}</li>`).join('')}</ul>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.clock}</span> ${t('gamePicker.decadeChallenge')}</h3>
            <p>${t('gamePicker.decadeChallengeHelp')}</p>
            <ul>${['gamePicker.decadeChallengeHint1', 'gamePicker.decadeChallengeHint2'].map((k) => `<li>${t(k)}</li>`).join('')}</ul>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.messageCircle}</span> ${t('gamePicker.oneWordSong')}</h3>
            <p>${t('gamePicker.oneWordSongHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.palmtree}</span> ${t('gamePicker.desertIslandDiscs')}</h3>
            <p>${t('gamePicker.desertIslandDiscsHelp')}</p>
          </section>
          <h3 class="game-help-category">${contentIcon('gamepad', 16)} ${t('gamePicker.funGames')}</h3>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.grid}</span> ${t('gamePicker.ticTacToe')}</h3>
            <p>${t('gamePicker.ticTacToeHelp')}</p>
            <ul>${['gamePicker.ticTacToeHint1', 'gamePicker.ticTacToeHint2'].map((k) => `<li>${t(k)}</li>`).join('')}</ul>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.helpCircle}</span> ${t('gamePicker.twentyQuestions')}</h3>
            <p>${t('gamePicker.twentyQuestionsHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.link}</span> ${t('gamePicker.wordAssociation')}</h3>
            <p>${t('gamePicker.wordAssociationHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.scale}</span> ${t('gamePicker.wouldYouRather')}</h3>
            <p>${t('gamePicker.wouldYouRatherHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.book}</span> ${t('gamePicker.storyBuilder')}</h3>
            <p>${t('gamePicker.storyBuilderHelp')}</p>
          </section>
          <h3 class="game-help-category">${t('gamePicker.reflectionGames')}</h3>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.target}</span> ${t('gamePicker.oneWordCheckIn')}</h3>
            <p>${t('gamePicker.oneWordCheckInHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.sparkles}</span> ${t('gamePicker.threeWordDay')}</h3>
            <p>${t('gamePicker.threeWordDayHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.star}</span> ${t('gamePicker.tinyWinTracker')}</h3>
            <p>${t('gamePicker.tinyWinTrackerHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.smile}</span> ${t('gamePicker.emojiStory')}</h3>
            <p>${t('gamePicker.emojiStoryHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.cookie}</span> ${t('gamePicker.fortuneCookie')}</h3>
            <p>${t('gamePicker.fortuneCookieHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.newspaper}</span> ${t('gamePicker.headlineWriter')}</h3>
            <p>${t('gamePicker.headlineWriterHelp')}</p>
          </section>
          <section class="game-help-section">
            <h3><span class="game-help-section__icon">${ICONS.compass}</span> ${t('gamePicker.valuesCardSort')}</h3>
            <p>${t('gamePicker.valuesCardSortHelp')}</p>
          </section>
          <div class="game-help-tip">
            <span class="game-help-tip__icon">${ICONS.lightbulb}</span>
            <strong>${t('gamePicker.tipLabel')}</strong> ${t('gamePicker.tipContent')}
          </div>
        </div>
      </div>
    `;
}
