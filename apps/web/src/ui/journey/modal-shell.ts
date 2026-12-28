/**
 * Journey Modal Shell Markup & Event Binding
 *
 * Builds the Journey modal shell HTML and wires backdrop, close, share,
 * collapsible milestones, connect, and Escape-key listeners.
 *
 * @module journey/modal-shell
 */

import { t } from '../../i18n/index.js';
import type { getMilestones } from '../ferni-milestones.ui.js';
import { JOURNEY_ICONS } from '../icons/journey-icons.js';
import { renderConnectionBanner } from './connection-banner.js';
import { renderCategory, renderJourneyMap } from './milestones-view.js';
import { relationshipOverviewHtml } from './relationship-overview.js';
import type { ConnectionState, JourneyCategoryMeta } from './types.js';

const ICONS = JOURNEY_ICONS;

export interface JourneyModalShellData {
  connectionState: ConnectionState;
  grouped: Record<string, ReturnType<typeof getMilestones>>;
  categoryMeta: Record<string, JourneyCategoryMeta>;
  celebrated: number;
  total: number;
}

export function buildJourneyModalHtml(data: JourneyModalShellData): string {
  const { connectionState, grouped, categoryMeta, celebrated, total } = data;
  return `
    <div class="journey-backdrop"></div>
    <div class="journey-content">
      <header class="journey-header">
        <div class="journey-header__text">
          <span class="journey-eyebrow">${t('journey.eyebrow')}</span>
        </div>
        <button class="journey-close" aria-label="${t('common.close')}">
          ${ICONS.close}
        </button>
      </header>

      <div class="journey-body">
        ${relationshipOverviewHtml(renderJourneyMap)}
        
        ${renderConnectionBanner(connectionState)}
        
        <!-- Trust Insights Section - THE MEANINGFUL STORY -->
        <section class="journey-insights-section" id="journey-insights">
          <div class="journey-insights-header" role="button" tabindex="0" aria-expanded="true">
            <h3 class="journey-insights-title">
              ${ICONS.sparkles}
              <span>${t('journey.insights')}</span>
            </h3>
            <span class="journey-insights-toggle" role="button" tabindex="0">${ICONS.chevronDown}</span>
          </div>
          <div class="journey-insights-body">
            <!-- Loading state - will be replaced with actual data -->
            <div class="journey-insights-loading">
              <div class="journey-insights-skeleton"></div>
              <div class="journey-insights-skeleton journey-insights-skeleton--short"></div>
              <p class="journey-insights-loading-text">${t('journey.loadingStory')}</p>
            </div>
          </div>
        </section>

        <!-- Milestones Section -->
        <section class="journey-milestones-section">
          <div class="journey-milestones-header" role="button" tabindex="0" aria-expanded="true">
            <h3 class="journey-milestones-title">${t('journey.milestones')}</h3>
            <span class="journey-milestones-count">${celebrated}/${total}</span>
            <span class="journey-milestones-toggle" role="button" tabindex="0">${ICONS.chevronDown}</span>
          </div>
          <div class="journey-milestones-body">
            ${Object.entries(grouped)
              .map(([category, items]) => renderCategory(category, items, categoryMeta))
              .join('')}
          </div>
        </section>
      </div>

      <footer class="journey-footer">
        <p>${t('journey.motivation')}</p>
        <button class="journey-share">
          ${ICONS.share}
          <span>${t('journey.share')}</span>
        </button>
      </footer>
    </div>
  `;
}

export interface JourneyModalListenerHandlers {
  onClose: () => void;
  onShare: () => void;
  onConnect: () => void;
  onConnectionStateChange: EventListener;
  onIndicatorStateChange: EventListener;
}

export function bindJourneyModalListeners(
  modal: HTMLElement,
  handlers: JourneyModalListenerHandlers
): void {
  modal.querySelector('.journey-backdrop')?.addEventListener('click', handlers.onClose);
  modal.querySelector('.journey-close')?.addEventListener('click', handlers.onClose);
  modal.querySelector('.journey-share')?.addEventListener('click', handlers.onShare);

  const milestonesHeader = modal.querySelector('.journey-milestones-header');
  const milestonesBody = modal.querySelector('.journey-milestones-body');
  if (milestonesHeader && milestonesBody) {
    const toggleMilestones = () => {
      const isExpanded = milestonesHeader.getAttribute('aria-expanded') === 'true';
      milestonesHeader.setAttribute('aria-expanded', String(!isExpanded));
      milestonesBody.classList.toggle('collapsed', isExpanded);
      milestonesHeader.classList.toggle('collapsed', isExpanded);
    };
    milestonesHeader.addEventListener('click', toggleMilestones);
    milestonesHeader.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
        e.preventDefault();
        toggleMilestones();
      }
    });
  }

  modal.querySelector('.journey-connect-btn')?.addEventListener('click', handlers.onConnect);
  window.addEventListener('ferni:connection-heart-state', handlers.onConnectionStateChange);
  window.addEventListener('ferni:indicator-state', handlers.onIndicatorStateChange);

  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      handlers.onClose();
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);
}
