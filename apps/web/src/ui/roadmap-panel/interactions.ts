/**
 * Roadmap Panel Event Binding & Interactive Controls
 */

import { t } from '../../i18n/index.js';
import {
  roadmapService,
  smartPromptTracker,
  type RoadmapFeature,
} from '../../services/roadmap.service.js';
import { ICONS } from './icons.js';
import { renderSeedsTooltipHtml } from './render-overview.js';
import type { RoadmapCategory, RoadmapEventHandlers } from './types.js';

export function bindOverviewEvents(modal: HTMLElement, handlers: RoadmapEventHandlers): void {
  modal.querySelector('.roadmap-panel__backdrop')?.addEventListener('click', handlers.onHide);
  modal.querySelector('.roadmap-panel__close')?.addEventListener('click', handlers.onHide);

  modal.querySelectorAll('.roadmap-card').forEach((card) => {
    card.addEventListener('click', () => {
      const featureId = (card as HTMLElement).dataset.featureId;
      if (!featureId) return;
      const feature = roadmapService.getFeature(featureId);
      if (feature) handlers.onShowFeatureDetail(feature);
    });
  });

  modal.querySelector('.roadmap-panel__suggest-btn')?.addEventListener('click', () => {
    handlers.onShowSuggestion();
  });

  modal.querySelectorAll('.roadmap-recommendation').forEach((card) => {
    card.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('.roadmap-recommendation__dismiss')) return;

      const featureId = (card as HTMLElement).dataset.featureId;
      if (!featureId) return;
      const feature = roadmapService.getFeature(featureId);
      if (feature) handlers.onShowFeatureDetail(feature);
    });
  });

  modal.querySelectorAll('.roadmap-recommendation__dismiss').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const featureId = (btn as HTMLElement).dataset.dismiss;
      if (!featureId) return;
      smartPromptTracker.dismissFeature(featureId);
      handlers.onShowOverview();
    });
  });

  modal.querySelector('.roadmap-panel__seed-info-trigger')?.addEventListener('click', () => {
    showSeedsInfoTooltip(modal);
  });
}

export function showSeedsInfoTooltip(modal: HTMLElement): void {
  const existingTooltip = modal.querySelector('.roadmap-panel__seeds-tooltip');
  if (existingTooltip) {
    existingTooltip.remove();
    return;
  }

  const trigger = modal.querySelector('.roadmap-panel__seed-info-trigger');
  if (!trigger) return;

  const tooltip = document.createElement('div');
  tooltip.className = 'roadmap-panel__seeds-tooltip';
  tooltip.innerHTML = renderSeedsTooltipHtml();

  const rect = trigger.getBoundingClientRect();
  const modalRect = modal.getBoundingClientRect();
  tooltip.style.position = 'absolute';
  tooltip.style.top = `${rect.bottom - modalRect.top + 8}px`;
  tooltip.style.left = `${rect.left - modalRect.left - 100}px`;

  modal.querySelector('.roadmap-panel__card')?.appendChild(tooltip);

  const closeTooltip = (e: Event) => {
    if (!tooltip.contains(e.target as Node) && e.target !== trigger) {
      tooltip.remove();
      document.removeEventListener('click', closeTooltip);
    }
  };
  setTimeout(() => document.addEventListener('click', closeTooltip), 0);
}

export function bindDetailEvents(
  modal: HTMLElement,
  _feature: RoadmapFeature,
  handlers: RoadmapEventHandlers
): void {
  modal.querySelector('.roadmap-panel__backdrop')?.addEventListener('click', handlers.onHide);
  modal.querySelector('.roadmap-panel__close')?.addEventListener('click', handlers.onHide);
  modal.querySelector('.roadmap-panel__back')?.addEventListener('click', handlers.onShowOverview);

  const slider = modal.querySelector<HTMLInputElement>('.roadmap-detail__slider');
  bindSeedSlider(modal, slider);
  bindVoteButtons(modal, slider, handlers);
}

function bindSeedSlider(modal: HTMLElement, slider: HTMLInputElement | null): void {
  const sliderCount = modal.querySelector('.roadmap-detail__slider-count');
  const sliderLabel = modal.querySelector('.roadmap-detail__slider-label');
  if (!slider || !sliderCount) return;

  const updateSliderDisplay = () => {
    const value = parseInt(slider.value, 10);
    sliderCount.textContent = String(value);
    if (sliderLabel) {
      sliderLabel.textContent =
        value === 1
          ? t('roadmap.seedToPlant') || 'seed to plant'
          : t('roadmap.seedsToPlant') || 'seeds to plant';
    }
    const maxVal = parseInt(slider.max, 10);
    const percent = maxVal > 1 ? ((value - 1) / (maxVal - 1)) * 100 : 100;
    slider.style.setProperty('--slider-percent', `${percent}%`);
  };

  slider.addEventListener('input', updateSliderDisplay);
  updateSliderDisplay();

  modal.querySelectorAll('.roadmap-detail__slider-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.action;
      const current = parseInt(slider.value, 10);
      const max = parseInt(slider.max, 10);

      if (action === 'increase' && current < max) {
        slider.value = String(current + 1);
      } else if (action === 'decrease' && current > 1) {
        slider.value = String(current - 1);
      }
      updateSliderDisplay();
    });
  });
}

function bindVoteButtons(
  modal: HTMLElement,
  slider: HTMLInputElement | null,
  handlers: RoadmapEventHandlers
): void {
  const plantBtn = modal.querySelector<HTMLButtonElement>('.roadmap-detail__plant-btn');
  if (plantBtn) {
    plantBtn.addEventListener('click', () => {
      void (async () => {
        const featureId = plantBtn.dataset.feature;
        if (!featureId || !slider) return;

        const seeds = parseInt(slider.value, 10);
        plantBtn.disabled = true;
        await roadmapService.vote(featureId, seeds);

        const updatedFeature = roadmapService.getFeature(featureId);
        if (updatedFeature) handlers.onShowFeatureDetail(updatedFeature);
      })();
    });
  }

  const removeBtn = modal.querySelector<HTMLButtonElement>('.roadmap-detail__remove-btn');
  if (removeBtn) {
    removeBtn.addEventListener('click', () => {
      void (async () => {
        const featureId = removeBtn.dataset.feature;
        if (!featureId) return;

        removeBtn.disabled = true;
        await roadmapService.unvote(featureId);

        const updatedFeature = roadmapService.getFeature(featureId);
        if (updatedFeature) handlers.onShowFeatureDetail(updatedFeature);
      })();
    });
  }
}

export function bindSuggestionEvents(modal: HTMLElement, handlers: RoadmapEventHandlers): void {
  modal.querySelector('.roadmap-panel__backdrop')?.addEventListener('click', handlers.onHide);
  modal.querySelector('.roadmap-panel__close')?.addEventListener('click', handlers.onHide);
  modal.querySelector('.roadmap-panel__back')?.addEventListener('click', handlers.onShowOverview);

  const titleInput = modal.querySelector<HTMLInputElement>('#suggestion-title');
  const titleCount = modal.querySelector('#title-count');
  if (titleInput && titleCount) {
    titleInput.addEventListener('input', () => {
      titleCount.textContent = String(titleInput.value.length);
    });
  }

  const descInput = modal.querySelector<HTMLTextAreaElement>('#suggestion-description');
  const descCount = modal.querySelector('#desc-count');
  if (descInput && descCount) {
    descInput.addEventListener('input', () => {
      descCount.textContent = String(descInput.value.length);
    });
  }

  const form = modal.querySelector<HTMLFormElement>('#suggestion-form');
  if (!form) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void handleSuggestionSubmit(modal, form, handlers);
  });
}

async function handleSuggestionSubmit(
  modal: HTMLElement,
  form: HTMLFormElement,
  handlers: RoadmapEventHandlers
): Promise<void> {
  const title = modal.querySelector<HTMLInputElement>('#suggestion-title')?.value.trim();
  const description =
    modal.querySelector<HTMLTextAreaElement>('#suggestion-description')?.value.trim() ?? '';
  const category = modal.querySelector<HTMLSelectElement>('#suggestion-category')
    ?.value as RoadmapCategory;

  if (!title) return;

  const submitBtn = form.querySelector<HTMLButtonElement>('.roadmap-suggestion__submit');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="roadmap-suggestion__submit-text">${t('roadmap.submitting') || 'Planting...'}</span>`;
  }

  const result = await roadmapService.submitSuggestion(title, description, category);

  if (result.success) {
    handlers.onShowSuggestionSuccess();
  } else {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `
        <span class="roadmap-suggestion__submit-icon">${ICONS.seed}</span>
        <span class="roadmap-suggestion__submit-text">${t('roadmap.submitSuggestion') || 'Plant This Seed'}</span>
      `;
    }
    alert(result.error ?? 'Failed to submit suggestion');
  }
}

export function bindSuggestionSuccessEvents(
  modal: HTMLElement,
  handlers: RoadmapEventHandlers
): void {
  const backBtn = modal.querySelector('.roadmap-suggestion__success-btn');
  backBtn?.addEventListener('click', handlers.onShowOverview);
}
