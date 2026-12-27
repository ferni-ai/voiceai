/**
 * Journey Trust Insights Helpers & Renderers
 *
 * Data transformation, relative date formatting, HTML escaping, and HTML
 * builders for the Trust Insights section inside the Journey modal.
 *
 * @module journey/trust-insights
 */

import { t } from '../../i18n/index.js';
import { JOURNEY_ICONS } from '../icons/journey-icons.js';
import type { TrustJourneyData } from '../trust-journey/types.js';
import type { TrustInsights } from './types.js';

const ICONS = JOURNEY_ICONS;

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

export function formatRelativeDate(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} months ago`;
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatGrowthType(type: string): string {
  const labels: Record<string, string> = {
    emotional_regulation: 'Managing emotions better',
    perspective_shift: 'Seeing things differently',
    boundary_setting: 'Setting healthy boundaries',
    behavior_change: 'Making real changes',
    self_awareness: 'Knowing yourself deeper',
    coping_upgrade: 'Better coping strategies',
    goal_progress: 'Moving toward goals',
  };
  return labels[type] || 'Personal growth';
}

function formatWinType(type: string): string {
  const labels: Record<string, string> = {
    followed_through: 'Followed through',
    courage_moment: 'Showed courage',
    self_care: 'Took care of yourself',
    boundary_held: 'Held a boundary',
    hard_conversation: 'Had a hard talk',
    showed_up: 'Showed up anyway',
    tried_new_thing: 'Tried something new',
    asked_for_help: 'Asked for help',
    let_it_go: 'Let something go',
    effort_made: 'Made an effort',
  };
  return labels[type] || 'Small win';
}

export function transformTrustData(data: TrustJourneyData): TrustInsights {
  return {
    growthMoments: data.summary.growthMomentsNoticed,
    winsCelebrated: data.summary.winsCelebrated,
    boundariesSet: data.summary.boundariesSet,
    sharedMoments: data.summary.sharedMomentsCount,
    growthPatterns: data.growth.patterns.slice(0, 5).map((p) => ({
      type: formatGrowthType(p.type),
      count: p.count,
    })),
    recentWins: data.celebrations.wins.slice(0, 3).map((w) => ({
      type: formatWinType(w.type),
      description: w.description || w.whatHappened || 'A moment worth celebrating',
    })),
    timeline: data.timeline.slice(0, 5).map((entry) => ({
      date: entry.date,
      type: entry.type,
      title: entry.title,
      description: entry.description,
    })),
  };
}

export function buildTrustInsightsHtml(data: TrustInsights): string {
  const { growthMoments, winsCelebrated, boundariesSet, sharedMoments, growthPatterns, recentWins, timeline } = data;
  return `
    <!-- Trust Stats Grid -->
    <div class="journey-trust-stats">
      <div class="journey-trust-stat">
        <span class="journey-trust-stat__icon">${ICONS.leaf}</span>
        <span class="journey-trust-stat__value">${growthMoments}</span>
        <span class="journey-trust-stat__label">${t('journey.growthMoments')}</span>
      </div>
      <div class="journey-trust-stat">
        <span class="journey-trust-stat__icon">${ICONS.trophy}</span>
        <span class="journey-trust-stat__value">${winsCelebrated}</span>
        <span class="journey-trust-stat__label">${t('journey.winsCelebrated')}</span>
      </div>
      <div class="journey-trust-stat">
        <span class="journey-trust-stat__icon">${ICONS.shield}</span>
        <span class="journey-trust-stat__value">${boundariesSet}</span>
        <span class="journey-trust-stat__label">${t('journey.boundariesYouSet')}</span>
      </div>
      <div class="journey-trust-stat">
        <span class="journey-trust-stat__icon">${ICONS.messageHeart}</span>
        <span class="journey-trust-stat__value">${sharedMoments}</span>
        <span class="journey-trust-stat__label">${t('journey.sharedMoments')}</span>
      </div>
    </div>

    ${growthPatterns.length > 0 ? `
      <!-- Growth Patterns -->
      <div class="journey-trust-section">
        <h4 class="journey-trust-section__title">${t('journey.howYouveGrown')}</h4>
        <div class="journey-growth-patterns">
          ${growthPatterns.map((p) => `
            <span class="journey-growth-tag">
              ${p.type}
              <span class="journey-growth-tag__count">${p.count}x</span>
            </span>
          `).join('')}
        </div>
      </div>
    ` : ''}

    ${recentWins.length > 0 ? `
      <!-- Recent Wins -->
      <div class="journey-trust-section">
        <h4 class="journey-trust-section__title">${t('journey.recentWins')}</h4>
        <div class="journey-wins-list">
          ${recentWins.map((w) => `
            <div class="journey-win-item">
              <span class="journey-win-item__icon">${ICONS.trophy}</span>
              <div class="journey-win-item__content">
                <span class="journey-win-item__type">${w.type}</span>
                <p class="journey-win-item__desc">${escapeHtml(w.description)}</p>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    ${timeline.length > 0 ? `
      <!-- Timeline Peek -->
      <div class="journey-trust-section">
        <h4 class="journey-trust-section__title">${t('journey.ourStoryStart')}</h4>
        <div class="journey-timeline-peek">
          ${timeline.slice(0, 3).map((item) => `
            <div class="journey-timeline-item journey-timeline-item--${item.type}">
              <span class="journey-timeline-item__date">${formatRelativeDate(item.date)}</span>
              <span class="journey-timeline-item__title">${escapeHtml(item.title)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

export function buildTrustInsightsLoadingHtml(): string {
  return `
      <div class="journey-insights-loading">
        <div class="journey-insights-skeleton"></div>
        <div class="journey-insights-skeleton journey-insights-skeleton--short"></div>
        <p class="journey-insights-loading-text">${t('journey.loadingStory')}</p>
      </div>
    `;
}

export function buildTrustInsightsEmptyHtml(): string {
  return `
    <div class="journey-insights-empty">
      <span class="journey-insights-empty__icon">${ICONS.sparkles}</span>
      <h4 class="journey-insights-empty__title">${t('journey.ourStoryStart')}</h4>
      <p class="journey-insights-empty__text">
        As we talk more, I'll notice your growth, celebrate your wins, 
        and remember what matters to you. Check back soon.
      </p>
    </div>
  `;
}

export function setupInsightsToggle(modal: HTMLElement): void {
  const insightsHeader = modal.querySelector('.journey-insights-header');
  const insightsBody = modal.querySelector('.journey-insights-body');

  if (insightsHeader && insightsBody) {
    // Remove existing listeners before adding by replacing with clone
    insightsHeader.replaceWith(insightsHeader.cloneNode(true));
    const newHeader = modal.querySelector('.journey-insights-header');

    if (newHeader) {
      // Toggle function must use newHeader (not the replaced insightsHeader)
      const toggle = () => {
        const isExpanded = newHeader.getAttribute('aria-expanded') === 'true';
        newHeader.setAttribute('aria-expanded', String(!isExpanded));
        insightsBody.classList.toggle('collapsed', isExpanded);
        newHeader.classList.toggle('collapsed', isExpanded);
      };

      newHeader.addEventListener('click', toggle);
      newHeader.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    }
  }
}
