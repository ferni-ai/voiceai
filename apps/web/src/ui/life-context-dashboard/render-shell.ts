/**
 * Life Context Dashboard Modal Shell & Empty State Renderers
 *
 * @module life-context-dashboard/render-shell
 */

import { t } from '../../i18n/index.js';
import { renderDomains, renderPatterns, renderScores, renderTriggers } from './render-sections.js';
import {
  formatTimestamp,
  ICONS,
  type LifeContextDashboardState,
  type TriggerCategoryConfigItem,
} from './types.js';

function renderLifeContextEmptyState(): string {
  const previewDomains = [
    { nameKey: 'lifeContext.domains.sleep', icon: ICONS.moon, color: 'var(--color-maya)' },
    { nameKey: 'lifeContext.domains.schedule', icon: ICONS.calendar, color: 'var(--color-alex)' },
    { nameKey: 'lifeContext.domains.finances', icon: ICONS.chart, color: 'var(--color-peter)' },
    { nameKey: 'lifeContext.domains.goals', icon: ICONS.target, color: 'var(--color-jordan)' },
    { nameKey: 'lifeContext.domains.people', icon: ICONS.heart, color: 'var(--color-nayan)' },
    { nameKey: 'lifeContext.domains.habits', icon: ICONS.repeat, color: 'var(--color-maya)' },
  ];

  return `
    <div class="life-context-empty">
      <!-- Hero: Icon + Title -->
      <div class="life-context-empty__hero">
        <div class="life-context-empty__icon">${ICONS.globe}</div>
        <div class="life-context-empty__text">
          <h3 class="life-context-empty__title">${t('lifeContext.emptyState.title')}</h3>
          <p class="life-context-empty__message">
            Your life doesn't happen in silos. Sleep affects work. Relationships shape goals.
            As we talk, I'll start noticing how different areas of your life influence each other.
          </p>
        </div>
      </div>

      <!-- Preview: Domains I'll track -->
      <div class="life-context-empty__preview">
        <div class="life-context-empty__preview-label">${t('lifeContext.emptyState.previewLabel')}</div>
        <div class="life-context-empty__domains">
          ${previewDomains
            .map(
              (domain) => `
            <div class="life-context-empty__domain">
              <div class="life-context-empty__domain-icon" style="color: ${domain.color}">
                ${domain.icon}
              </div>
              <div class="life-context-empty__domain-name">${t(domain.nameKey)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- Connection visualization -->
      <div class="life-context-empty__connections">
        <div class="life-context-empty__connection-dot" style="background: var(--color-maya)"></div>
        <div class="life-context-empty__connection-line"></div>
        <div class="life-context-empty__connection-dot" style="background: var(--color-alex)"></div>
        <div class="life-context-empty__connection-line"></div>
        <div class="life-context-empty__connection-dot" style="background: var(--color-peter)"></div>
        <div class="life-context-empty__connection-line"></div>
        <div class="life-context-empty__connection-dot" style="background: var(--color-jordan)"></div>
      </div>

      <!-- Vision Statement -->
      <div class="life-context-empty__vision">
        Patterns will emerge. When one part of life shifts, I'll notice how others respond.
      </div>

      <!-- CTA -->
      <div class="life-context-empty__cta">
        <button class="life-context-empty__cta-btn" data-action="start-conversation">
          ${t('lifeContext.emptyState.ctaButton')}
        </button>
      </div>
    </div>
  `;
}

export function renderLifeContextContent(
  state: LifeContextDashboardState,
  triggerCategoryConfig: Record<string, TriggerCategoryConfigItem>
): string {
  if (state.isLoading) {
    return `
      <div class="life-context-loading">
        <div class="life-context-spinner"></div>
        <div class="life-context-loading__text">${t('lifeContext.loading', 'Checking in on your world...')}</div>
      </div>
    `;
  }

  if (state.error) {
    return `
      <div class="life-context-empty">
        <div class="life-context-empty__icon">${ICONS.layers}</div>
        <div class="life-context-empty__title">${t('lifeContext.error.title', "Couldn't check in right now")}</div>
        <div class="life-context-empty__message">${state.error}</div>
      </div>
    `;
  }

  if (!state.data) {
    return renderLifeContextEmptyState();
  }

  const data = state.data;

  return `
    ${renderScores(data)}
    ${renderDomains(data.stressIndicators)}
    ${renderPatterns(data.patterns)}
    ${renderTriggers(data.triggers, triggerCategoryConfig)}
  `;
}

export function renderLifeContextModal(
  state: LifeContextDashboardState,
  triggerCategoryConfig: Record<string, TriggerCategoryConfigItem>
): string {
  const timestampText = state.data ? formatTimestamp(new Date(state.data.timestamp)) : '';

  return `
    <div class="life-context-modal-backdrop"></div>
    <div class="life-context-modal" role="dialog" aria-modal="true" aria-labelledby="life-context-title">
      <div class="life-context-modal__header">
        <div class="life-context-modal__eyebrow">${t('lifeContext.eyebrow', 'WHAT I NOTICE').toUpperCase()}</div>
        <h2 id="life-context-title" class="life-context-modal__title">
          ${t('lifeContext.title', 'Your World')}
        </h2>
        <p class="life-context-modal__subtitle">
          ${t('lifeContext.subtitle', 'How things are looking across your life')}
        </p>
        <button class="life-context-modal__close" aria-label="${t('common.close', 'Close')}" data-action="close">
          ${ICONS.close}
        </button>
      </div>
      <div class="life-context-modal__content">
        ${renderLifeContextContent(state, triggerCategoryConfig)}
      </div>
      <div class="life-context-modal__footer">
        <span class="life-context-modal__footer-info">
          ${timestampText ? t('lifeContext.footer.updated', { time: timestampText }, 'Updated {time}') : t('lifeContext.footer.watching', 'Keeping an eye on things')}
        </span>
      </div>
    </div>
  `;
}
