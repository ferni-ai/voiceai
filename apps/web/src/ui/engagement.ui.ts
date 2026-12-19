/**
 * Engagement UI Component - "Daily Check-in"
 *
 * Thin facade orchestrating the centered floating modal for daily rituals,
 * streaks, and emotional weather, delegating section renderers and verbatim
 * styles to ./engagement/.
 *
 * @module ui/engagement
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { getDemoEngagementData, isDemoDataEnabled } from '../services/engagement-demo-data.js';
import { engagementService } from '../services/engagement.service.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  STAGGER_DELAYS,
  getStaggerDelay,
  injectSharedStyles,
  renderCloseButton,
  renderEmptyState,
} from './engagement-components.js';
import {
  renderStatsSection,
  renderStreaksSection,
  renderWeatherSection,
  renderWeatherTrend,
} from './engagement/render-sections.js';
import { getEngagementLayoutStyles } from './engagement/styles-layout.js';
import { getEngagementSectionsStyles } from './engagement/styles-sections.js';
import { getEngagementThemeStyles } from './engagement/styles-themes.js';
import type {
  EmotionalWeatherData,
  EngagementCssTokens,
  EngagementData,
  EngagementStats,
  RitualStreakData,
} from './engagement/types.js';

export type { EmotionalWeatherData, EngagementData, EngagementStats, RitualStreakData };

const log = createLogger('EngagementUI');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const ENGAGEMENT_CSS_TOKENS: EngagementCssTokens = {
  backdrop: 'rgba(44, 37, 32, 0.75)',
  cardBg: 'var(--color-background-elevated, #fffdfb)',
  trendPointDelay: 'calc(var(--index) * 60ms)',
  imp: '!important',
};

export class EngagementUI {
  private container: HTMLElement | null = null;
  private panelVisible: boolean = false;
  private styleElement: HTMLStyleElement | null = null;
  private hasDataLoaded: boolean = false;

  initialize(): void {
    if (this.container) return;

    const existingPanel = document.getElementById('engagement-panel');
    if (existingPanel) existingPanel.remove();

    injectSharedStyles();
    this.createStyles();
    this.createPanel();
  }

  private createPanel(): void {
    this.container = document.createElement('div');
    this.container.id = 'engagement-panel';
    this.container.className = 'engagement-panel';
    this.container.setAttribute('role', 'dialog');
    this.container.setAttribute('aria-modal', 'true');
    this.container.setAttribute('aria-label', t('engagementPanel.title'));
    this.container.setAttribute('aria-hidden', 'true');

    this.container.innerHTML = `
      <div class="engagement-panel__backdrop"></div>
      <div class="engagement-panel__card">
        <header class="engagement-panel__header">
          <h2 class="engagement-panel__title">${t('engagementPanel.title')}</h2>
          ${renderCloseButton(t('accessibility.closePanel'))}
        </header>
        <div class="engagement-panel__content" id="engagement-content">
          ${this.renderEmptyState()}
        </div>
      </div>
    `;

    document.body.appendChild(this.container);

    const backdrop = this.container.querySelector('.engagement-panel__backdrop');
    backdrop?.addEventListener('click', () => this.hide());

    const closeBtn = this.container.querySelector('.engagement-close-btn');
    closeBtn?.addEventListener('click', () => this.hide());

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.panelVisible) {
        this.hide();
      }
    });
  }

  /** No check-ins yet: say what fills this panel, never invented habits or streaks. */
  private renderEmptyState(): string {
    return renderEmptyState(
      'sunny',
      t('engagementPanel.emptyTitle'),
      t('engagementPanel.emptyMessage')
    );
  }

  update(data: EngagementData): void {
    if (!this.container) return;
    this.hasDataLoaded = true;

    const content = this.container.querySelector('#engagement-content');
    if (!content) return;

    const sections: string[] = [];
    const latestWeather = data.weatherHistory[0];
    if (latestWeather) sections.push(renderWeatherSection(latestWeather));
    if (data.weatherHistory.length > 1) {
      sections.push(renderWeatherTrend(data.weatherHistory.slice(0, 7)));
    }
    if (data.ritualStreaks.length > 0) sections.push(renderStreaksSection(data.ritualStreaks));
    sections.push(renderStatsSection(data.stats));

    content.innerHTML = sections.join('');

    if (!prefersReducedMotion()) {
      const cards = content.querySelectorAll('.engagement-card');
      cards.forEach((card, index) => {
        const delay = getStaggerDelay(index, STAGGER_DELAYS.CARD);
        (card as HTMLElement).style.animationDelay = `${delay}ms`;
      });
    }
  }

  show(): void {
    if (!this.container) return;

    this.panelVisible = true;
    this.container.classList.add('engagement-panel--visible');
    this.container.setAttribute('aria-hidden', 'false');

    if (!this.hasDataLoaded) void this.loadData();
  }

  private async loadData(): Promise<void> {
    log.debug('Loading engagement data...');

    const cachedData = engagementService.getCachedData();
    if (cachedData) {
      log.debug('Using cached engagement data');
      this.update(cachedData);
      this.hasDataLoaded = true;
      return;
    }

    const userId = localStorage.getItem('ferni_user_id');
    if (userId) {
      const data = await engagementService.fetchEngagementData(userId);
      if (data) {
        log.debug('Loaded engagement data from API');
        this.update(data);
        this.hasDataLoaded = true;
        return;
      }
    }

    if (isDemoDataEnabled()) {
      log.debug('Loading demo engagement data');
      const demoData = getDemoEngagementData();
      this.update(demoData);
      this.hasDataLoaded = true;
      return;
    }

    // A failed load is not "nothing here yet"; the next open retries.
    const content = this.container?.querySelector('#engagement-content');
    if (userId && content) {
      content.innerHTML = renderEmptyState(
        'cloudy',
        t('engagementPanel.loadFailedTitle'),
        t('engagementPanel.loadFailedMessage')
      );
    }
  }

  hide(): void {
    if (!this.container) return;

    this.panelVisible = false;
    this.container.setAttribute('aria-hidden', 'true');

    trackedTimeout(
      () => {
        this.container?.classList.remove('engagement-panel--visible');
      },
      prefersReducedMotion() ? 0 : DURATION.NORMAL
    );
  }

  toggle(): void {
    if (this.panelVisible) this.hide();
    else this.show();
  }

  isVisible(): boolean {
    return this.panelVisible;
  }

  private createStyles(): void {
    const styleId = 'engagement-ui-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent =
      getEngagementLayoutStyles(ENGAGEMENT_CSS_TOKENS) +
      getEngagementSectionsStyles(ENGAGEMENT_CSS_TOKENS) +
      getEngagementThemeStyles(ENGAGEMENT_CSS_TOKENS);

    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    _clearAllTimeouts();

    if (this.container) {
      this.container.remove();
      this.container = null;
    }

    if (this.styleElement) {
      this.styleElement.remove();
      this.styleElement = null;
    }

    this.panelVisible = false;
    this.hasDataLoaded = false;
  }
}

let engagementUI: EngagementUI | null = null;

export function getEngagementUI(): EngagementUI {
  if (!engagementUI) engagementUI = new EngagementUI();
  return engagementUI;
}

export function initializeEngagementUI(): void {
  getEngagementUI().initialize();
}

export default EngagementUI;
