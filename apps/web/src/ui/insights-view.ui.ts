/**
 * Insights View - "What I'm Noticing" relationship-focused insights modal.
 *
 * Thin facade orchestrating lifecycle and DOM state while delegating section
 * markup, API loading, event wiring, and verbatim styles to ./insights-view/.
 *
 * @module insights-view.ui
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { injectSharedStyles } from './engagement-components.js';
import { bindInsightsViewEvents, loadInsightsData } from './insights-view/controller.js';
import { renderInsightsContentHtml, renderInsightsViewHtml } from './insights-view/sections.js';
import { getInsightsEmptyStyles } from './insights-view/styles-empty.js';
import { getInsightsHoldingStyles } from './insights-view/styles-holding.js';
import { getInsightsLayoutStyles } from './insights-view/styles-layout.js';
import { getInsightsNoticingStyles } from './insights-view/styles-noticing.js';
import { getInsightsThemesStyles } from './insights-view/styles-themes.js';
import type { InsightData, InsightsCssTokens } from './insights-view/types.js';

export type { InsightData };

const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const INSIGHTS_CSS_TOKENS: InsightsCssTokens = {
  backdrop: 'rgba(44, 37, 32, 0.75)',
  cardBg: 'var(--color-background-elevated, #fffdfb)',
  glowTint: 'var(--persona-tint, rgba(74, 103, 65, 0.15))',
  ringTint: 'var(--persona-tint, rgba(74, 103, 65, 0.12))',
  bgSecondaryWarm: 'var(--color-background-secondary, rgba(44, 37, 32, 0.03))',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  iconInnerShadow:
    '\n          0 4px 20px var(--persona-tint, rgba(74, 103, 65, 0.25)),\n          inset 0 1px 0 rgba(255, 255, 255, 0.15)',
  capMemoryA: 'rgba(74, 103, 65, 0.15)',
  capMemoryB: 'rgba(74, 103, 65, 0.05)',
  capPatternA: 'rgba(58, 107, 115, 0.15)',
  capPatternB: 'rgba(58, 107, 115, 0.05)',
  personaPeter: 'var(--persona-peter, #3a6b73)',
  capGrowthA: 'rgba(166, 122, 106, 0.15)',
  capGrowthB: 'rgba(166, 122, 106, 0.05)',
  personaMaya: 'var(--persona-maya, #a67a6a)',
  capConcernA: 'rgba(196, 133, 106, 0.15)',
  capConcernB: 'rgba(196, 133, 106, 0.05)',
  personaJordan: 'var(--persona-jordan, #c4856a)',
  midnightGlow: 'rgba(74, 103, 65, 0.2)',
  midnightRingB: 'rgba(255, 255, 255, 0.03)',
  midnightBgTertiary: 'var(--color-background-tertiary, rgba(255, 255, 255, 0.03))',
  midnightMemoryA: 'rgba(74, 103, 65, 0.25)',
  midnightMemoryB: 'rgba(74, 103, 65, 0.1)',
  midnightPatternA: 'rgba(58, 107, 115, 0.25)',
  midnightPatternB: 'rgba(58, 107, 115, 0.1)',
  midnightGrowthA: 'rgba(166, 122, 106, 0.25)',
  midnightGrowthB: 'rgba(166, 122, 106, 0.1)',
  midnightConcernA: 'rgba(196, 133, 106, 0.25)',
  midnightConcernB: 'rgba(196, 133, 106, 0.1)',
  glowDuration: '4s',
  floatDuration: '6s',
  zeroDelay: '0ms',
  imp: '!important',
};

export class InsightsView {
  private container: HTMLElement | null = null;
  private visible: boolean = false;
  private styleElement: HTMLStyleElement | null = null;
  private data: InsightData | null = null;

  initialize(): void {
    if (this.container) return;

    const existing = document.getElementById('insights-view');
    if (existing) existing.remove();

    injectSharedStyles();
    this.createStyles();
    this.createView();
  }

  private createView(): void {
    this.container = document.createElement('div');
    this.container.id = 'insights-view';
    this.container.className = 'insights-view';
    this.container.setAttribute('role', 'dialog');
    this.container.setAttribute('aria-modal', 'true');
    this.container.setAttribute('aria-label', t('accessibility.whatFerniIsNoticing'));
    this.container.setAttribute('aria-hidden', 'true');

    this.container.innerHTML = renderInsightsViewHtml(this.data);
    document.body.appendChild(this.container);

    bindInsightsViewEvents(
      this.container,
      () => this.hide(),
      () => this.visible
    );
  }

  update(data: InsightData): void {
    this.data = data;

    if (!this.container) return;

    const content = this.container.querySelector('#insights-content');
    if (!content) return;

    const html = renderInsightsContentHtml(this.data);
    content.innerHTML = html;
    content.removeAttribute('aria-busy');
    content.setAttribute(
      'data-state',
      content.querySelector('.insights-empty-state') ? 'empty' : 'ready'
    );

    if (!prefersReducedMotion()) {
      const sections = content.querySelectorAll('.insights-section');
      sections.forEach((section, i) => {
        (section as HTMLElement).style.animationDelay = `${i * 80}ms`;
      });
    }
  }

  show(): void {
    if (!this.container) this.initialize(); // its button can beat the deferred init
    if (!this.container) return;
    this.visible = true;
    this.container.classList.add('insights-view--visible');
    this.container.setAttribute('aria-hidden', 'false');

    if (!this.data) {
      void loadInsightsData(this.container, (data) => this.update(data));
    }
  }

  hide(): void {
    if (!this.container) return;

    this.visible = false;
    this.container.setAttribute('aria-hidden', 'true');

    trackedTimeout(
      () => {
        this.container?.classList.remove('insights-view--visible');
      },
      prefersReducedMotion() ? 0 : DURATION.NORMAL
    );
  }

  toggle(): void {
    if (this.visible) {
      this.hide();
    } else {
      this.show();
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  private createStyles(): void {
    const styleId = 'insights-view-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent =
      getInsightsLayoutStyles(INSIGHTS_CSS_TOKENS) +
      getInsightsNoticingStyles() +
      getInsightsHoldingStyles() +
      getInsightsEmptyStyles(INSIGHTS_CSS_TOKENS) +
      getInsightsThemesStyles(INSIGHTS_CSS_TOKENS);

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

    this.visible = false;
    this.data = null;
  }
}

let insightsView: InsightsView | null = null;

export function getInsightsView(): InsightsView {
  insightsView ??= new InsightsView();
  return insightsView;
}

export function initializeInsightsView(): void {
  const view = getInsightsView();
  view.initialize();
}

export default InsightsView;
