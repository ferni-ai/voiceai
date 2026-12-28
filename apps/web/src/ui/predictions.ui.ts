/**
 * Predictions UI Component - "Predictions"
 *
 * Thin facade orchestrating the Predictions modal lifecycle, data loading,
 * and resolution modal while delegating data loading, view markup, and
 * verbatim styles to ./predictions/.
 *
 * @module predictions.ui
 */

import { DURATION, prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { injectSharedStyles, renderCloseButton } from './engagement-components.js';
import { toneBand, type PredictionData } from '../services/prediction-data.js';
import { openResolutionModal } from './prediction-resolution-modal.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { playMicroExpression } from './better-than-human.ui.js';
import {
  enhancePredictionsWithNarrative,
  injectStorytellingStyles,
} from './visualization-storytelling.js';
import { loadPredictionsData } from './predictions/data-loader.js';
import { getPredictionsEmptyStyles } from './predictions/styles-empty.js';
import { getPredictionsModalStyles } from './predictions/styles-modal.js';
import { getPredictionsPanelStyles } from './predictions/styles-panel.js';
import type {
  PredictionsCssTokens,
  PredictionsUIData,
  ResolutionSubmit,
} from './predictions/types.js';
import {
  renderEmptyState,
  renderPredictionGroup,
  renderStatsHeader,
} from './predictions/views.js';

export type { PredictionsUIData, ResolutionSubmit };

const { trackedTimeout } = createTimeoutTracker();

const PREDICTIONS_CSS_TOKENS: PredictionsCssTokens = {
  backdropBg: `rgba(44, 37, 32, 0.75)`,
  cardBg: 'var(--color-bg-elevated, #FFFDFB)',
  cardBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cardShadow: `0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)`,
  personaPrimary: 'var(--persona-primary, var(--color-accent-primary))',
  emptyTintStart: 'var(--persona-tint, rgba(74, 103, 65, 0.15))',
  emptyTintEnd: 'var(--persona-tint, rgba(74, 103, 65, 0.05))',
  emptyCtaBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.06))',
  midnightTintStart: `rgba(74, 103, 65, 0.25)`,
  midnightTintEnd: `rgba(74, 103, 65, 0.1)`,
  floatDuration: '3s',
  imp: '!important',
};

export class PredictionsUI {
  private container: HTMLElement | null = null;
  private panelVisible: boolean = false;
  private styleElement: HTMLStyleElement | null = null;
  private currentPredictions: PredictionData[] = [];
  private onResolutionSubmit: ResolutionSubmit | null = null;
  private hasDataLoaded: boolean = false;

  initialize(): void {
    if (this.container) return;

    const existingPanel = document.getElementById('predictions-panel');
    if (existingPanel) existingPanel.remove();

    injectSharedStyles();
    injectStorytellingStyles();
    this.createStyles();
    this.createPanel();
  }

  private createPanel(): void {
    this.container = document.createElement('div');
    this.container.id = 'predictions-panel';
    this.container.className = 'predictions-panel';
    this.container.setAttribute('role', 'dialog');
    this.container.setAttribute('aria-modal', 'true');
    this.container.setAttribute('aria-label', t('titles.predictions'));
    this.container.setAttribute('aria-hidden', 'true');

    this.container.innerHTML = `
      <div class="predictions-panel__backdrop"></div>
      <div class="predictions-panel__card">
        <header class="predictions-panel__header">
          <h2 class="predictions-panel__title">${t('titles.predictions')}</h2>
          ${renderCloseButton(t('accessibility.closePanel'))}
        </header>
        <div class="predictions-panel__content" id="predictions-content">
          ${renderEmptyState()}
        </div>
      </div>
    `;

    document.body.appendChild(this.container);

    this.container.querySelector('.predictions-panel__backdrop')?.addEventListener('click', () => this.hide());
    this.container.querySelector('.engagement-close-btn')?.addEventListener('click', () => this.hide());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.panelVisible) this.hide();
    });
  }

  setOnResolutionSubmit(callback: ResolutionSubmit): void {
    this.onResolutionSubmit = callback;
  }

  update(data: PredictionsUIData): void {
    if (!this.container) return;

    this.hasDataLoaded = true;
    this.currentPredictions = data.predictions;

    const content = this.container.querySelector('#predictions-content');
    if (!content) return;

    if (data.predictions.length === 0) {
      content.innerHTML = renderEmptyState();
      return;
    }

    const sections: string[] = [renderStatsHeader(data)];
    const pending = data.predictions.filter((p) => p.status === 'pending');
    if (pending.length > 0) {
      sections.push(renderPredictionGroup(t('predictions.activePredictions'), pending, true));
    }

    const resolved = data.predictions.filter((p) => p.status === 'resolved');
    if (resolved.length > 0) {
      sections.push(renderPredictionGroup(t('predictions.recentResults'), resolved.slice(0, 10), false));
    }

    content.innerHTML = sections.join('');

    content.querySelectorAll('.prediction-resolve-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const predictionId = (e.currentTarget as HTMLElement).dataset.predictionId;
        if (predictionId) this.showResolutionModal(predictionId);
      });
    });

    if (!prefersReducedMotion()) {
      content.querySelectorAll('.prediction-card').forEach((card, index) => {
        (card as HTMLElement).style.animationDelay = `${index * 60}ms`;
      });
    }

    enhancePredictionsWithNarrative(
      content as HTMLElement,
      data.accuracy,
      data.totalResolved,
      data.currentStreak
    );
  }

  private showResolutionModal(predictionId: string): void {
    const prediction = this.currentPredictions.find((p) => p.id === predictionId);
    const submit = this.onResolutionSubmit;
    if (!prediction || !submit) return;

    openResolutionModal({
      prediction,
      submit: (actuals) => submit(predictionId, actuals),
      onScored: (score) => this.triggerResolutionEQ(score.accuracy),
    });
  }

  private triggerResolutionEQ(accuracy: number): void {
    const band = toneBand(accuracy);
    const expression =
      band === 'spotOn' ? 'pride_flash' : band === 'close' ? 'warmth_pulse' : 'understanding';
    trackedTimeout(() => playMicroExpression(expression), 200);
  }

  show(): void {
    if (!this.container) this.initialize();
    if (!this.container) return;

    this.panelVisible = true;
    this.container.classList.add('predictions-panel--visible');
    this.container.setAttribute('aria-hidden', 'false');

    if (!this.hasDataLoaded) void this.loadData();
  }

  private async loadData(): Promise<void> {
    const result = await loadPredictionsData();
    if (result.status === 'loaded') {
      this.update(result.data);
      this.hasDataLoaded = true;
      return;
    }

    const content = this.container?.querySelector('#predictions-content');
    if (content) {
      content.innerHTML =
        result.status === 'empty'
          ? renderEmptyState()
          : `<div class="predictions-empty"><p class="predictions-empty__cta-text">${t('predictions.loadFailed')}</p></div>`;
    }
  }

  hide(): void {
    if (!this.container) return;

    this.panelVisible = false;
    this.container.setAttribute('aria-hidden', 'true');

    trackedTimeout(
      () => {
        this.container?.classList.remove('predictions-panel--visible');
      },
      prefersReducedMotion() ? 0 : DURATION.NORMAL
    );
  }

  toggle(): void {
    if (this.panelVisible) this.hide();
    else this.show();
  }

  private createStyles(): void {
    const styleId = 'predictions-ui-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent =
      getPredictionsPanelStyles(PREDICTIONS_CSS_TOKENS) +
      getPredictionsModalStyles(PREDICTIONS_CSS_TOKENS) +
      getPredictionsEmptyStyles(PREDICTIONS_CSS_TOKENS);

    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
    if (this.styleElement) {
      this.styleElement.remove();
      this.styleElement = null;
    }
  }
}

let predictionsUI: PredictionsUI | null = null;

export function getPredictionsUI(): PredictionsUI {
  if (!predictionsUI) predictionsUI = new PredictionsUI();
  return predictionsUI;
}

export function initializePredictionsUI(): void {
  getPredictionsUI().initialize();
}

export default PredictionsUI;
