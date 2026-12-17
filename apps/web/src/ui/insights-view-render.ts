/** Empty and loading state renderers for Insights View. */

import { t } from '../i18n/index.js';
import { playMicroExpression } from './better-than-human.ui.js';
import { CHAPTER_ICONS } from './icons/hub-icons.js';

export function renderInsightsLoadingHtml(): string {
  return `
    <div class="insights-loading">
      <div class="insights-loading__spinner" aria-hidden="true"></div>
      <p class="insights-loading__text">${t('common.loading')}</p>
    </div>
  `;
}

export const INSIGHTS_EXTRA_STYLES = `
      .insights-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-3);
        padding: var(--space-8) var(--space-4);
        color: var(--color-text-muted);
      }
      .insights-loading__spinner {
        width: var(--space-8);
        height: var(--space-8);
        border: 2px solid var(--color-border-subtle);
        border-top-color: var(--color-accent-primary);
        border-radius: var(--radius-full);
        animation: insightsSpin var(--duration-slower) linear infinite;
      }
      @keyframes insightsSpin { to { transform: rotate(360deg); } }
      .insights-loading__text { margin: 0; font-size: var(--text-sm); }
      .insights-holding__talk-btn {
        min-height: var(--tap-target-min, 44px);
        padding: var(--space-1) var(--space-3);
        border-radius: var(--radius-full);
        border: 1px solid var(--color-border-medium);
        background: transparent;
        color: var(--color-accent-text);
        font-family: var(--font-body);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
        flex-shrink: 0;
      }
      .insights-holding__talk-btn:hover,
      .insights-holding__talk-btn:focus-visible { border-color: var(--color-accent-primary); }
`;

export function renderInsightsEmptyStateHtml(icons: Record<string, string>): string {
  playMicroExpression('warmth');
  return `
    <div class="insights-empty-state">
      <div class="insights-empty__hero">
        <div class="insights-empty__glow"></div>
        <div class="insights-empty__icon-ring">
          <div class="insights-empty__icon-inner">${icons.pattern}</div>
        </div>
        <h3 class="insights-empty__title">${t('insights.learning')}</h3>
        <p class="insights-empty__subtitle">${t('insights.learningDesc')}</p>
      </div>
      <div class="insights-empty__capabilities">
        <div class="insights-empty__capability" style="--delay: 0ms">
          <div class="insights-empty__cap-icon insights-empty__cap-icon--memory">${icons.memory}</div>
          <div class="insights-empty__cap-content">
            <span class="insights-empty__cap-title">${t('insights.perfectMemory')}</span>
            <span class="insights-empty__cap-desc">${t('insights.memoryDesc')}</span>
          </div>
        </div>
        <div class="insights-empty__capability" style="--delay: 80ms">
          <div class="insights-empty__cap-icon insights-empty__cap-icon--pattern">${icons.pattern}</div>
          <div class="insights-empty__cap-content">
            <span class="insights-empty__cap-title">${t('insights.patternRecognition')}</span>
            <span class="insights-empty__cap-desc">${t('insightsView.patternDesc')}</span>
          </div>
        </div>
        <div class="insights-empty__capability" style="--delay: 160ms">
          <div class="insights-empty__cap-icon insights-empty__cap-icon--growth">${icons.growth}</div>
          <div class="insights-empty__cap-content">
            <span class="insights-empty__cap-title">${t('insights.gentleGrowth')}</span>
            <span class="insights-empty__cap-desc">${t('insights.growthDesc')}</span>
          </div>
        </div>
        <div class="insights-empty__capability" style="--delay: 240ms">
          <div class="insights-empty__cap-icon insights-empty__cap-icon--concern">${icons.concern}</div>
          <div class="insights-empty__cap-content">
            <span class="insights-empty__cap-title">${t('insights.guardianPresence')}</span>
            <span class="insights-empty__cap-desc">${t('insights.guardianDesc')}</span>
          </div>
        </div>
      </div>
      <div class="insights-empty__invitation">
        <p class="insights-empty__invitation-text">${t('insightsView.emptyNote')}</p>
        <p class="insights-empty__invitation-text">${t('insights.keepTalking')}</p>
        <div class="insights-empty__invitation-footer">
          <span class="insights-empty__invitation-icon" aria-hidden="true">${CHAPTER_ICONS.celebration.replace(/width="24" height="24"/, 'width="16" height="16"')}</span>
          ${t('insights.betterThanMemory')}
        </div>
      </div>
    </div>
  `;
}
