/**
 * Roadmap Panel Suggestion Modal Renderers
 */

import { t } from '../../i18n/index.js';
import { roadmapService } from '../../services/roadmap.service.js';
import { ICONS } from './icons.js';
import { CATEGORY_PLATFORM } from './types.js';

export function renderSuggestionModalHtml(): string {
  const seedBalance = roadmapService.getSeedBalance();
  const coreCategoryLabel = t('roadmap.categories.platform') || 'Ferni - New Capabilities';

  return `
      <div class="roadmap-panel__backdrop"></div>
      <div class="roadmap-panel__card roadmap-panel__card--suggestion">
        <header class="roadmap-panel__header">
          <button class="roadmap-panel__back" aria-label="${t('common.back')}">${ICONS.back}</button>
          <div class="roadmap-panel__header-content">
            <p class="roadmap-panel__eyebrow">
              <span class="roadmap-panel__eyebrow-icon">${ICONS.lightbulb}</span>
              ${t('roadmap.newIdea') || 'New Idea'}
            </p>
            <h2 class="roadmap-panel__title" id="roadmap-title">${t('roadmap.plantNewSeed') || 'Plant a New Seed'}</h2>
          </div>
          <div class="roadmap-panel__seed-balance" title="${t('roadmap.seedBalanceTooltip') || 'Your seeds to plant on features'}">
            <span class="roadmap-panel__seed-icon">${ICONS.seed}</span>
            <span class="roadmap-panel__seed-count">${seedBalance}</span>
          </div>
          <button class="roadmap-panel__close" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>

        <div class="roadmap-panel__body">
          <p class="roadmap-suggestion__intro">
            ${t('roadmap.suggestionIntro') || 'Have an idea for something Ferni should do? Plant a seed and let the community water it!'}
          </p>

          <form class="roadmap-suggestion__form" id="suggestion-form">
            <div class="roadmap-suggestion__field">
              <label class="roadmap-suggestion__label" for="suggestion-title">
                ${t('roadmap.suggestionTitle') || 'What should Ferni be able to do?'}
              </label>
              <input
                type="text"
                id="suggestion-title"
                class="roadmap-suggestion__input"
                placeholder="${t('roadmap.suggestionTitlePlaceholder') || "e.g., Remember my pet's name"}"
                maxlength="100"
                required>
              <span class="roadmap-suggestion__char-count"><span id="title-count">0</span>/100</span>
            </div>

            <div class="roadmap-suggestion__field">
              <label class="roadmap-suggestion__label" for="suggestion-description">
                ${t('roadmap.suggestionDescription') || 'Tell us more (optional)'}
              </label>
              <textarea
                id="suggestion-description"
                class="roadmap-suggestion__textarea"
                placeholder="${t('roadmap.suggestionDescriptionPlaceholder') || 'Why would this be helpful? How would you use it?'}"
                maxlength="500"
                rows="4"></textarea>
              <span class="roadmap-suggestion__char-count"><span id="desc-count">0</span>/500</span>
            </div>

            <div class="roadmap-suggestion__field">
              <label class="roadmap-suggestion__label" for="suggestion-category">
                ${t('roadmap.suggestionCategory') || 'Category'}
              </label>
              <select id="suggestion-category" class="roadmap-suggestion__select" required>
                <option value="connect">${t('roadmap.categories.connect') || 'Connect - Relationships & Communication'}</option>
                <option value="personalize">${t('roadmap.categories.personalize') || 'Personalize - Make Ferni Yours'}</option>
                <option value="${CATEGORY_PLATFORM}">${coreCategoryLabel}</option>
              </select>
            </div>

            <div class="roadmap-suggestion__cost-notice">
              <span class="roadmap-suggestion__cost-icon">${ICONS.seed}</span>
              <span class="roadmap-suggestion__cost-text">
                ${t('roadmap.suggestionCost') || 'Submitting costs 5 seeds (shows commitment, prevents spam)'}
              </span>
            </div>

            <button
              type="submit"
              class="roadmap-suggestion__submit"
              ${seedBalance < 5 ? 'disabled' : ''}>
              <span class="roadmap-suggestion__submit-icon">${ICONS.seed}</span>
              <span class="roadmap-suggestion__submit-text">${t('roadmap.submitSuggestion') || 'Plant This Seed'}</span>
            </button>

            ${
              seedBalance < 5
                ? `
              <p class="roadmap-suggestion__warning">
                ${t('roadmap.needMoreSeeds') || 'You need at least 5 seeds to submit a suggestion. Have more conversations to earn seeds!'}
              </p>
            `
                : ''
            }
          </form>
        </div>
      </div>
    `;
}

export function renderSuggestionSuccessHtml(): string {
  return `
      <div class="roadmap-suggestion__success">
        <div class="roadmap-suggestion__success-icon">${ICONS.seed}</div>
        <h3 class="roadmap-suggestion__success-title">${t('roadmap.suggestionPlanted') || 'Your seed has been planted!'}</h3>
        <p class="roadmap-suggestion__success-text">
          ${t('roadmap.suggestionThanks') || 'Thank you for sharing your idea. Others can now water it with their seeds!'}
        </p>
        <button class="roadmap-suggestion__success-btn">
          ${t('roadmap.backToRoadmap') || 'Back to Roadmap'}
        </button>
      </div>
    `;
}
