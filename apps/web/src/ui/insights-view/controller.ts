/**
 * Insights View DOM & Data Helpers
 *
 * Binds modal interaction listeners and loads insights payloads from the API.
 *
 * @module insights-view/controller
 */

import { t } from '../../i18n/index.js';
import { relationshipStageService } from '../../services/relationship-stage.service.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { renderInsightsLoadingHtml } from '../insights-view-render.js';
import { bindPanelCrossLinks } from '../panel-cross-links.js';
import { renderInsightsEmptyState } from './sections.js';
import type { InsightData } from './types.js';

const log = createLogger('InsightsView');

export function bindInsightsViewEvents(
  container: HTMLElement,
  onHide: () => void,
  isVisible: () => boolean
): void {
  const backdrop = container.querySelector('.insights-view__backdrop');
  backdrop?.addEventListener('click', onHide);

  const closeBtn = container.querySelector('.engagement-close-btn');
  closeBtn?.addEventListener('click', onHide);

  container.querySelector('#insights-content')?.addEventListener('click', (e) => {
    const talkBtn = (e.target as HTMLElement | null)?.closest('[data-action="talk-about-holding"]');
    if (!talkBtn) return;
    onHide();
    window.dispatchEvent(
      new CustomEvent('ferni:start-conversation', {
        detail: { personaId: 'ferni' },
      })
    );
  });

  bindPanelCrossLinks(container, onHide);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isVisible()) {
      onHide();
    }
  });
}

function showLoadFailed(container: HTMLElement | null): void {
  const content = container?.querySelector('#insights-content');
  if (content) {
    content.removeAttribute('aria-busy');
    content.setAttribute('data-state', 'error');
    content.innerHTML = `<p class="insights-empty__invitation-text" role="alert">${t('insightsView.loadFailed')}</p>`;
  }
}

export async function loadInsightsData(
  container: HTMLElement | null,
  onLoaded: (data: InsightData) => void
): Promise<void> {
  try {
    const userId = localStorage.getItem('ferni_user_id');
    if (!userId) {
      log.debug('No user ID, showing empty state');
      const content = container?.querySelector('#insights-content');
      if (content) {
        content.removeAttribute('aria-busy');
        content.setAttribute('data-state', 'empty');
        content.innerHTML = renderInsightsEmptyState();
      }
      return;
    }

    const content = container?.querySelector('#insights-content');
    if (content) {
      content.setAttribute('data-state', 'loading');
      content.setAttribute('aria-busy', 'true');
      content.innerHTML = renderInsightsLoadingHtml();
    }

    const [response] = await Promise.all([
      apiGet<InsightData>(`/api/insights/${userId}`),
      relationshipStageService.loadFromBackend(),
    ]);
    if (response.ok && response.data) {
      onLoaded(response.data);
    } else {
      log.warn(`Insights returned ${response.status}`);
      showLoadFailed(container);
    }
  } catch (error) {
    log.warn('Failed to load insights', error);
    showLoadFailed(container);
  }
}
