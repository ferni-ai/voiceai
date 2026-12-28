/**
 * Cognitive Insights UI - "What I've Learned"
 *
 * Thin facade orchestrating the floating modal lifecycle and events while
 * delegating content rendering, superhuman API fetches, and verbatim styles
 * to ./cognitive-insights/.
 *
 * @module cognitive-insights.ui
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  fetchSuperhumanInsights,
  loadCognitiveInsightsWithSuperhuman,
} from './cognitive-insights/api.js';
import { renderCognitiveContentHtml } from './cognitive-insights/render-content.js';
import { getCognitiveCoreStyles } from './cognitive-insights/styles-core.js';
import { getCognitivePatternsStyles } from './cognitive-insights/styles-patterns.js';
import { getCognitiveSuperhumanStyles } from './cognitive-insights/styles-superhuman.js';
import { getCognitiveThemesStyles } from './cognitive-insights/styles-themes.js';
import type {
  CognitiveCssTokens,
  CognitiveInsightsData,
  CognitiveInsightsUICallbacks,
  CognitiveMemory,
  LearningPattern,
  SuperhumanInsight,
  TopicAbsence,
} from './cognitive-insights/types.js';
import { injectSharedStyles, renderCloseButton } from './engagement-components.js';

export type {
  CognitiveInsightsData,
  CognitiveInsightsUICallbacks,
  CognitiveMemory,
  LearningPattern,
  SuperhumanInsight,
  TopicAbsence,
};
export { fetchSuperhumanInsights, loadCognitiveInsightsWithSuperhuman };

const { trackedTimeout } = createTimeoutTracker();

const COGNITIVE_CSS_TOKENS: CognitiveCssTokens = {
  textMuted: 'var(--color-text-muted, #9a8f85)',
  backdrop: 'rgba(44, 37, 32, 0.75)',
  cardBg: 'var(--color-bg-elevated, #FFFDFB)',
  cardBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cardShadow: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  superhumanTint: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  midnightSuperhumanTint: 'var(--persona-tint, rgba(74, 103, 65, 0.2))',
  warningColor: 'var(--color-semantic-warning, #c49a6c)',
  midnightTextPrimary: 'var(--color-text-primary, #faf6f0)',
  midnightTextSecondary: 'var(--color-text-secondary, #f0ebe4)',
  midnightAccentSecondary: 'var(--color-accent-secondary, #7cb36b)',
  imp: '!important',
};

class CognitiveInsightsUI {
  private panel: HTMLElement | null = null;
  private callbacks: CognitiveInsightsUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;

  initialize(): void {
    if (this.panel) return;
    document.querySelectorAll('.cognitive-insights').forEach((el) => el.remove());

    injectSharedStyles();
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: CognitiveInsightsUICallbacks): void {
    this.callbacks = callbacks;
  }

  show(data: CognitiveInsightsData): void {
    this.initialize();
    if (!this.panel) return;

    this.renderContent(data);
    this.panel.classList.add('cognitive-insights--visible');
    this.isVisible = true;
  }

  showLoading(): void {
    this.initialize();
    if (!this.panel) return;
    const content = this.panel.querySelector('#cognitive-content');
    if (content) {
      content.innerHTML = `<div class="cognitive-insights__loading" style="text-align: center; padding: var(--space-8, 32px); color: ${COGNITIVE_CSS_TOKENS.textMuted};">${t('cognitive.loading')}</div>`;
    }
    this.panel.classList.add('cognitive-insights--visible');
    this.isVisible = true;
  }

  showError(onRetry?: () => void): void {
    this.initialize();
    if (!this.panel) return;
    const content = this.panel.querySelector('#cognitive-content');
    if (content) {
      content.innerHTML = `<div class="cognitive-insights__error" style="text-align: center; padding: var(--space-8, 32px); color: ${COGNITIVE_CSS_TOKENS.textMuted};">${t('cognitive.loadError')} <button type="button" style="color: var(--color-ferni-on-surface); background: none; border: none; cursor: pointer; text-decoration: underline;">${t('cognitive.tryAgain')}</button></div>`;
      const retryBtn = content.querySelector('button');
      if (retryBtn && onRetry) {
        retryBtn.addEventListener('click', onRetry);
      }
    }
    this.panel.classList.add('cognitive-insights--visible');
    this.isVisible = true;
  }

  hide(): void {
    if (!this.panel) return;

    this.panel.classList.remove('cognitive-insights--visible');
    this.isVisible = false;

    trackedTimeout(
      () => {
        this.callbacks.onClose?.();
      },
      prefersReducedMotion() ? 0 : DURATION.NORMAL
    );
  }

  toggle(data?: CognitiveInsightsData): void {
    if (this.isVisible) {
      this.hide();
    } else if (data) {
      this.show(data);
    }
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'cognitive-insights';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-label', t('cognitive.ariaLabel'));

    this.panel.innerHTML = `
      <div class="cognitive-insights__backdrop"></div>
      <div class="cognitive-insights__card">
        <header class="cognitive-insights__header">
          <h2 class="cognitive-insights__title">${t('cognitive.whatIveLearned')}</h2>
          ${renderCloseButton(t('accessibility.close'))}
        </header>
        <div class="cognitive-insights__content" id="cognitive-content">
          <div class="cognitive-insights__loading">${t('cognitive.loadingInsights')}</div>
        </div>
      </div>
    `;

    document.body.appendChild(this.panel);

    const backdrop = this.panel.querySelector('.cognitive-insights__backdrop');
    backdrop?.addEventListener('click', () => this.hide());

    const closeBtn = this.panel.querySelector('.engagement-close-btn');
    closeBtn?.addEventListener('click', () => this.hide());

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) {
        this.hide();
      }
    });
  }

  private renderContent(data: CognitiveInsightsData): void {
    const content = this.panel?.querySelector('#cognitive-content');
    if (!content) return;

    content.innerHTML = renderCognitiveContentHtml(data);

    content.querySelectorAll('.cognitive-insights__memory-delete').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = (btn as HTMLElement).dataset.id;
        if (id) this.callbacks.onDeleteMemory?.(id);
      });
    });
  }

  private injectStyles(): void {
    const styleId = 'cognitive-insights-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent =
      getCognitiveCoreStyles(COGNITIVE_CSS_TOKENS) +
      getCognitiveSuperhumanStyles(COGNITIVE_CSS_TOKENS) +
      getCognitivePatternsStyles(COGNITIVE_CSS_TOKENS) +
      getCognitiveThemesStyles(COGNITIVE_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.styleElement = null;
  }
}

let instance: CognitiveInsightsUI | null = null;

export function getCognitiveInsightsUI(): CognitiveInsightsUI {
  instance ??= new CognitiveInsightsUI();
  return instance;
}

export function initCognitiveInsightsUI(): void {
  getCognitiveInsightsUI().initialize();
}

export function showCognitiveInsights(data: CognitiveInsightsData): void {
  getCognitiveInsightsUI().show(data);
}

export function hideCognitiveInsights(): void {
  getCognitiveInsightsUI().hide();
}

export default CognitiveInsightsUI;
