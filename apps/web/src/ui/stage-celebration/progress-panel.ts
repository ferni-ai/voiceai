/**
 * Stage Celebration Progress Panel & Memories List
 *
 * Builds the legacy journey progress panel DOM and handles memory filtering
 * and formatting.
 *
 * @module stage-celebration/progress-panel
 */

import { isNoStreaksOn } from '../../config/no-streaks.js';
import { formatDate, formatRelativeTime, getLocale, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { relationshipStageService } from '../../services/relationship-stage.service.js';
import { getMemoryIcon, STAGE_ICONS } from './icons.js';

function formatMemoryDate(timestamp: string): string {
  const date = new Date(timestamp);
  const diffDays = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return t('common.today');
  if (diffDays < 7) return formatRelativeTime(date);
  if (diffDays < 30) return tp('stageCelebration.weeksAgo', Math.floor(diffDays / 7));
  return formatDate(date);
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function getFilterLabel(filterType: string): string {
  const labelKeys: Record<string, string> = {
    all: 'stages.all',
    'stage-up': 'stages.celebrationMilestones',
    'streak-milestone': 'stages.streaks',
    insight: 'stages.celebrationInsights',
    comeback: 'stageCelebration.filterReturns',
    'first-conversation': 'stageCelebration.filterFirsts',
  };
  return labelKeys[filterType] ? t(labelKeys[filterType]) : filterType;
}

export function updateMemoriesDisplay(panel: HTMLElement | null, filterType: string): void {
  if (!panel) return;

  const memoriesList = panel.querySelector('.memories-list');
  if (!memoriesList) return;

  const allMemories = relationshipStageService.getMemories();

  const memories = (
    filterType !== 'all' ? allMemories.filter((mem) => mem.type === filterType) : allMemories
  ).slice(0, 10);

  if (memories.length === 0) {
    const emptyMessage =
      filterType === 'all'
        ? t('stageCelebration.noMemories')
        : t('stageCelebration.noMemoriesFiltered', {
            filter: getFilterLabel(filterType).toLocaleLowerCase(getLocale()),
          });

    memoriesList.innerHTML = `
      <div class="no-memories">
        <div class="no-memories-icon">${STAGE_ICONS.heart}</div>
        <p class="no-memories-text">${emptyMessage}</p>
      </div>
    `;
  } else {
    memoriesList.innerHTML = memories
      .map(
        (mem, i) => `
      <div class="memory-item memory-item--${mem.type}" style="animation-delay: ${i * 50}ms">
        <div class="memory-icon-wrapper">${getMemoryIcon(mem.type)}</div>
        <div class="memory-content">
          <p class="memory-title">${escapeHtml(mem.title)}</p>
          <p class="memory-description">${escapeHtml(mem.description)}</p>
          <p class="memory-date">${formatMemoryDate(mem.timestamp)}</p>
        </div>
      </div>
    `
      )
      .join('');
  }
}

export function createProgressPanelDom(
  onHide: () => void,
  registerCleanup: (fn: () => void) => void
): HTMLElement {
  const panel = document.createElement('aside');
  panel.className = 'journey-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'journey-title');

  panel.innerHTML = `
    <div class="journey-backdrop"></div>
    <div class="journey-card">
      <header class="journey-header">
        <div class="journey-header-text">
          <span class="journey-eyebrow">${t('stages.yourJourney')}</span>
          <h2 class="journey-title" id="journey-title">${t('stages.growingTogether')}</h2>
        </div>
        <button class="journey-close" aria-label="${t('common.close')}">${STAGE_ICONS.close}</button>
      </header>
      <div class="journey-content">
        <!-- Current Stage -->
        <section class="current-stage-section">
          <div class="stage-icon">${STAGE_ICONS.leaf}</div>
          <div class="stage-info">
            <p class="stage-label">${t('journey.currentStage')}</p>
            <p class="stage-name"></p>
            <p class="stage-tagline"></p>
          </div>
        </section>
        
        <p class="stage-description"></p>
        
        <!-- Progress -->
        <section class="progress-section">
          <div class="progress-header">
            <span class="progress-label">${t('stages.progressToNext')}</span>
            <span class="progress-next"></span>
          </div>
          <div class="progress-bar">
            <div class="progress-fill"></div>
          </div>
          <p class="progress-requirement"></p>
        </section>
        
        <!-- Stats -->
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-icon">${STAGE_ICONS.messageCircle}</div>
            <p class="stat-value conversations-count"></p>
            <p class="stat-label">${t('stages.conversations')}</p>
          </div>
          <div class="stat-card">
            <div class="stat-icon">${STAGE_ICONS.calendar}</div>
            <p class="stat-value days-together"></p>
            <p class="stat-label">${t('stages.daysTogether')}</p>
          </div>
          ${isNoStreaksOn() ? '' : `<div class="stat-card">
            <div class="stat-icon">${STAGE_ICONS.trophy}</div>
            <p class="stat-value current-streak"></p>
            <p class="stat-label">${t('stages.dayStreak')}</p>
          </div>`}
        </div>
        <!-- Memories -->
        <section class="memories-section">
          <div class="memories-header">
            <span class="memories-icon">${STAGE_ICONS.sparkles}</span>
            <h3 class="memories-title">${t('stages.momentsShare')}</h3>
          </div>
          <div class="memories-filters">
            <button aria-label="${t('stages.all')}" class="memory-filter memory-filter--active" data-filter="all">${t('stages.all')}</button>
            <button aria-label="${t('stages.celebrationMilestones')}" class="memory-filter" data-filter="stage-up">${t('stages.celebrationMilestones')}</button>
            ${isNoStreaksOn() ? '' : `<button aria-label="${t('stages.streaks')}" class="memory-filter" data-filter="streak-milestone">${t('stages.streaks')}</button>`}
            <button aria-label="${t('stages.celebrationInsights')}" class="memory-filter" data-filter="insight">${t('stages.celebrationInsights')}</button>
          </div>
          <div class="memories-list"></div>
        </section>
      </div>
    </div>
  `;

  document.body.appendChild(panel);

  panel.querySelector('.journey-backdrop')?.addEventListener('click', onHide);
  panel.querySelector('.journey-close')?.addEventListener('click', onHide);

  panel.querySelectorAll('.memory-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filterType = (btn as HTMLElement).dataset.filter || 'all';
      panel
        .querySelectorAll('.memory-filter')
        .forEach((b) => b.classList.remove('memory-filter--active'));
      btn.classList.add('memory-filter--active');
      updateMemoriesDisplay(panel, filterType);
    });
  });

  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && panel.classList.contains('visible')) {
      onHide();
    }
  };
  document.addEventListener('keydown', handleEscape);
  registerCleanup(() => document.removeEventListener('keydown', handleEscape));

  return panel;
}
