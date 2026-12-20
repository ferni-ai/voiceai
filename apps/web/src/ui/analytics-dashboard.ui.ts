/**
 * Analytics Dashboard UI
 *
 * Thin facade orchestrating the engagement analytics dashboard and delegating
 * chart/section/view rendering and verbatim styles to ./analytics-dashboard/.
 *
 * @module analytics-dashboard.ui
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { getAnalyticsBaseStyles } from './analytics-dashboard/styles-base.js';
import { getAnalyticsGrowthStyles } from './analytics-dashboard/styles-growth.js';
import { getAnalyticsSectionStyles } from './analytics-dashboard/styles-sections.js';
import { getAnalyticsThemeStyles } from './analytics-dashboard/styles-states-theme.js';
import type {
  AnalyticsCssTokens,
  AnalyticsDashboardData,
  AnalyticsDashboardUICallbacks,
  GrowthInsight,
  GrowthSummary,
  MoodTrend,
  PredictionAccuracyTrend,
  StreakTrend,
} from './analytics-dashboard/types.js';
import {
  renderDashboardContent,
  renderErrorHtml,
  renderLoadingHtml,
} from './analytics-dashboard/views.js';
import { playMicroExpression } from './better-than-human.ui.js';

export type {
  AnalyticsDashboardData,
  AnalyticsDashboardUICallbacks,
  GrowthInsight,
  GrowthSummary,
  MoodTrend,
  PredictionAccuracyTrend,
  StreakTrend,
};

// Track setTimeout calls for memory leak prevention
const { trackedTimeout } = createTimeoutTracker();

const ANALYTICS_CSS_TOKENS: AnalyticsCssTokens = {
  cBackdrop: 'var(--color-utility-backdrop, rgba(44, 37, 32, 0.75))',
  cBorderSubtle: 'var(--color-border-subtle, rgba(44, 37, 32, 0.05))',
  cShadow: 'var(--shadow-2xl, 0 24px 48px rgba(44, 37, 32, 0.15))',
  cPersonaTint: 'var(--persona-tint, rgba(45, 90, 61, 0.1))',
  cBorderStrong: 'var(--color-border-subtle, rgba(44, 37, 32, 0.1))',
  d0: '0ms',
  d1: '0.8s',
  fs1: '10px',
};

class AnalyticsDashboardUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: AnalyticsDashboardUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;

  initialize(): void {
    if (this.panel) return;
    // HMR protection - clean up orphaned elements
    document.querySelectorAll('.analytics').forEach((el) => el.remove());
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: AnalyticsDashboardUICallbacks): void {
    this.callbacks = callbacks;
  }

  show(data: AnalyticsDashboardData): void {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.renderContent(data);
    this.panel.classList.add('analytics--visible');
    this.isVisible = true;

    this.triggerProgressEQ(data);
    if (!prefersReducedMotion()) {
      this.animateCharts();
    }
  }

  private triggerProgressEQ(data: AnalyticsDashboardData): void {
    if (data.currentLongestStreak >= 7) {
      trackedTimeout(() => playMicroExpression('pride_flash'), 300);
      return;
    }
    if (data.predictionAccuracy && data.predictionAccuracy >= 75) {
      trackedTimeout(() => playMicroExpression('delight_flash'), 300);
      return;
    }
    if (data.growthSummary && data.growthSummary.totalInsights > 0) {
      trackedTimeout(() => playMicroExpression('aha_flash'), 300);
      return;
    }
    if (data.totalDays >= 10) {
      trackedTimeout(() => playMicroExpression('warmth_pulse'), 300);
      return;
    }
    if (data.totalRituals > 0 || data.totalDays > 0) {
      trackedTimeout(() => playMicroExpression('understanding'), 400);
    }
  }

  showLoading(): void {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.wrapper.innerHTML = renderLoadingHtml();
    this.wrapper.querySelector('.analytics__close')?.addEventListener('click', () => this.hide());
    this.panel.classList.add('analytics--visible');
    this.isVisible = true;
  }

  showError(message = t('analyticsDashboard.loadError')): void {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.wrapper.innerHTML = renderErrorHtml(message);
    this.wrapper.querySelector('.analytics__close')?.addEventListener('click', () => this.hide());
    this.panel.classList.add('analytics--visible');
    this.isVisible = true;
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('analytics--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  toggle(data?: AnalyticsDashboardData): void {
    if (this.isVisible) {
      this.hide();
    } else if (data) {
      this.show(data);
    }
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'analytics';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('accessibility.analyticsDashboard'));

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'analytics__wrapper';
    this.panel.appendChild(this.wrapper);

    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.hide();
    });

    document.body.appendChild(this.panel);
  }

  private renderContent(data: AnalyticsDashboardData): void {
    if (!this.wrapper) return;

    this.wrapper.innerHTML = renderDashboardContent(data);
    this.wrapper.querySelector('.analytics__close')?.addEventListener('click', () => this.hide());
    this.wrapper
      .querySelector('.analytics__export')
      ?.addEventListener('click', () => this.callbacks.onExportData?.());
  }

  private animateCharts(): void {
    trackedTimeout(() => {
      this.wrapper
        ?.querySelectorAll('.analytics__mood-bar-fill, .analytics__streak-bar-fill')
        .forEach((el) => {
          (el as HTMLElement).style.height = 'var(--bar-height)';
        });
    }, DURATION.NORMAL);
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent = `${getAnalyticsBaseStyles(ANALYTICS_CSS_TOKENS)}
${getAnalyticsSectionStyles(ANALYTICS_CSS_TOKENS)}
${getAnalyticsThemeStyles(ANALYTICS_CSS_TOKENS)}
${getAnalyticsGrowthStyles(ANALYTICS_CSS_TOKENS)}`;
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.wrapper = null;
    this.styleElement = null;
  }
}

let instance: AnalyticsDashboardUI | null = null;

export function getAnalyticsDashboardUI(): AnalyticsDashboardUI {
  instance ??= new AnalyticsDashboardUI();
  return instance;
}

export function initAnalyticsDashboardUI(): void {
  getAnalyticsDashboardUI().initialize();
}

export function showAnalyticsDashboard(data: AnalyticsDashboardData): void {
  getAnalyticsDashboardUI().show(data);
}

export function showAnalyticsDashboardLoading(): void {
  getAnalyticsDashboardUI().showLoading();
}

export function showAnalyticsDashboardError(message?: string): void {
  getAnalyticsDashboardUI().showError(message);
}

export function hideAnalyticsDashboard(): void {
  getAnalyticsDashboardUI().hide();
}

export default AnalyticsDashboardUI;
