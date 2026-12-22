/**
 * Conversation Memory Modal Shell & Status Renderers
 *
 * SVG icons and HTML builders for the modal frame, stats bar, loading state,
 * error state, and footer text.
 *
 * @module conversation-memory/render-shell
 */

import { t } from '../../i18n/index.js';
import { formatDuration } from './api.js';
import type { ConversationContext, ConversationMemory } from './types.js';

export const MEMORY_ICONS = {
  close: `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  brain: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-2.54"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-2.54"/></svg>`,
  heart: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
  verified: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  alertCircle: `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
};

export function renderStatsLoadingHtml(): string {
  return `
    <div class="memory-stats-loading">
      <div class="memory-stat-skeleton">
        <div class="memory-skeleton memory-skeleton--value"></div>
        <div class="memory-skeleton memory-skeleton--label"></div>
      </div>
      <div class="memory-stat-skeleton">
        <div class="memory-skeleton memory-skeleton--value"></div>
        <div class="memory-skeleton memory-skeleton--label"></div>
      </div>
      <div class="memory-stat-skeleton">
        <div class="memory-skeleton memory-skeleton--value"></div>
        <div class="memory-skeleton memory-skeleton--label"></div>
      </div>
      <div class="memory-stat-skeleton">
        <div class="memory-skeleton memory-skeleton--value"></div>
        <div class="memory-skeleton memory-skeleton--label"></div>
      </div>
    </div>
  `;
}

export function buildMemoryModalHtml(): string {
  return `
    <div class="memory-modal-backdrop"></div>
    <div class="memory-modal">
      <header class="memory-modal__header">
        <p class="memory-modal__eyebrow">${t('memoryBrowser.eyebrow')}</p>
        <h2 id="memory-title" class="memory-modal__title">${t('memoryBrowser.title')}</h2>
        <p id="memory-subtitle" class="memory-modal__subtitle">${t('memoryBrowser.subtitle')}</p>
        <button class="memory-modal__close" aria-label="${t('common.close')}">${MEMORY_ICONS.close}</button>
      </header>
      
      <div id="memory-stats" class="memory-stats" aria-live="polite">
        ${renderStatsLoadingHtml()}
      </div>
      
      <div class="memory-search">
        <input 
          type="search" 
          class="memory-search__input" 
          placeholder="${t('placeholders.searchConversations')}"
          id="memory-search-input"
          aria-label="${t('placeholders.searchConversations')}"
        />
      </div>
      
      <div class="memory-tabs" role="tablist" aria-label="${t('memoryBrowser.title')}">
        <button 
          role="tab" 
          aria-selected="true" 
          aria-controls="memory-panel-conversations"
          id="memory-tab-conversations"
          class="memory-tab active" 
          data-tab="conversations"
        >${t('memoryBrowser.tabs.conversations')}</button>
        <button 
          role="tab" 
          aria-selected="false" 
          aria-controls="memory-panel-remembered"
          id="memory-tab-remembered"
          class="memory-tab" 
          data-tab="remembered"
        >${t('memoryBrowser.tabs.remembered')}</button>
        <button 
          role="tab" 
          aria-selected="false" 
          aria-controls="memory-panel-topics"
          id="memory-tab-topics"
          class="memory-tab" 
          data-tab="topics"
        >${t('memoryBrowser.tabs.topics')}</button>
      </div>
      
      <div 
        class="memory-content" 
        id="memory-content" 
        role="tabpanel" 
        aria-labelledby="memory-tab-conversations"
        aria-live="polite"
      >
        <div class="memory-loading" aria-label="${t('memoryBrowser.loading')}">
          <div class="memory-spinner" aria-hidden="true"></div>
        </div>
      </div>
      
      <footer class="memory-modal__footer">
        <span class="memory-modal__footer-info" id="memory-footer-info" aria-live="polite"></span>
        <button class="memory-btn" data-action="close">${t('common.done')}</button>
      </footer>
    </div>
  `;
}

export function buildStatsHtml(
  memory: ConversationMemory | null,
  context: ConversationContext | null,
  isLoading: boolean
): string {
  if (isLoading) {
    return renderStatsLoadingHtml();
  }

  if (!memory) {
    return `
      <div class="memory-stat">
        <div class="memory-stat__value">0</div>
        <div class="memory-stat__label">${t('memoryBrowser.stats.conversations')}</div>
      </div>
      <div class="memory-stat">
        <div class="memory-stat__value">—</div>
        <div class="memory-stat__label">${t('memoryBrowser.stats.timeTogether')}</div>
      </div>
      <div class="memory-stat">
        <div class="memory-stat__value">0</div>
        <div class="memory-stat__label">${t('memoryBrowser.stats.thingsRemembered')}</div>
      </div>
      <div class="memory-stat">
        <div class="memory-stat__value">—</div>
        <div class="memory-stat__label">${t('memoryBrowser.stats.since')}</div>
      </div>
    `;
  }

  const durationText = memory.totalDuration ? formatDuration(memory.totalDuration) : '—';
  const firstConvDate = memory.firstConversation
    ? new Date(memory.firstConversation).toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      })
    : '—';

  return `
    <div class="memory-stat">
      <div class="memory-stat__value">${memory.totalConversations}</div>
      <div class="memory-stat__label">${t('memoryBrowser.stats.conversations')}</div>
    </div>
    <div class="memory-stat">
      <div class="memory-stat__value">${durationText}</div>
      <div class="memory-stat__label">${t('memoryBrowser.stats.timeTogether')}</div>
    </div>
    <div class="memory-stat">
      <div class="memory-stat__value">${context?.rememberedDetails?.length ?? 0}</div>
      <div class="memory-stat__label">${t('memoryBrowser.stats.thingsRemembered')}</div>
    </div>
    <div class="memory-stat">
      <div class="memory-stat__value">${firstConvDate}</div>
      <div class="memory-stat__label">${t('memoryBrowser.stats.since')}</div>
    </div>
  `;
}

export function buildLoadingPanelHtml(): string {
  return `
      <div class="memory-loading" role="status" aria-label="${t('memoryBrowser.loading')}">
        <div class="memory-spinner" aria-hidden="true"></div>
      </div>
    `;
}

export function buildErrorStateHtml(errorMessage: string): string {
  const _errorKey = errorMessage || 'generic';
  const title = t(`memoryBrowser.error.title`);
  const message = t(`memoryBrowser.error.message`);

  return `
    <div class="memory-error" role="alert">
      <div class="memory-error__icon" aria-hidden="true">${MEMORY_ICONS.alertCircle}</div>
      <h3 class="memory-error__title">${title}</h3>
      <p class="memory-error__text">${message}</p>
      <button class="memory-error__retry">${t('memoryBrowser.error.retry')}</button>
    </div>
  `;
}

export function formatMemoryFooter(memory: ConversationMemory | null): string {
  if (!memory?.firstConversation) return '';
  const firstDate = new Date(memory.firstConversation).toLocaleDateString();
  return t('memoryBrowser.footer', { date: firstDate });
}
