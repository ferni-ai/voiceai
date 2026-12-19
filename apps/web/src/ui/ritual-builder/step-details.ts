/**
 * Ritual Builder Step 1: Customize Practice Details
 *
 * @module ritual-builder/step-details
 */

import { t } from '../../i18n/index.js';
import {
  escapeAttr,
  escapeHtml,
  renderBackButton,
  renderCloseButton,
} from '../engagement-components.js';
import { builderCopy } from './copy-and-templates.js';
import type { CustomRitual } from './types.js';

export interface DetailsStepHandlers {
  onClose: () => void;
  onBack: () => void;
  onNext: () => void;
}

export function renderDetailsStep(
  wrapper: HTMLElement,
  ritual: CustomRitual,
  handlers: DetailsStepHandlers
): void {
  const copy = builderCopy();
  const durationOptions = ['30 sec', '1 min', '2 min', '5 min', '10 min', '15 min'];
  const frequencyOptions: [string, string][] = [
    ['daily', t('rituals.frequency.daily', 'Every day')],
    ['weekday', t('rituals.frequency.weekday', 'Weekdays')],
    ['weekend', t('rituals.frequency.weekend', 'Weekends')],
    ['weekly', t('rituals.frequency.weekly', 'Weekly')],
  ];
  const timeOptions = ['morning', 'afternoon', 'evening', 'anytime'];

  wrapper.innerHTML = `
    <header class="ritual-builder__header">
      ${renderBackButton(copy.buttons.back)}
      <h2>${copy.customizeTitle}</h2>
      ${renderCloseButton(copy.buttons.close)}
    </header>

    <div class="ritual-builder__form">
      <div class="ritual-builder__field">
        <label for="ritual-name">${copy.fieldLabels.name}</label>
        <input
          type="text"
          id="ritual-name"
          class="engagement-input"
          value="${escapeAttr(ritual.name)}"
          placeholder="${escapeAttr(copy.placeholders.name)}"
        />
      </div>

      <div class="ritual-builder__field">
        <label for="ritual-desc">${copy.fieldLabels.description}</label>
        <textarea
          id="ritual-desc"
          class="engagement-textarea"
          rows="2"
          placeholder="${escapeAttr(copy.placeholders.description)}"
        >${escapeHtml(ritual.description)}</textarea>
      </div>

      <div class="ritual-builder__row">
        <div class="ritual-builder__field">
          <label>${copy.fieldLabels.duration}</label>
          <select id="ritual-duration" class="engagement-select">
            ${durationOptions
              .map(
                (d) =>
                  `<option value="${d}" ${ritual.duration === d ? 'selected' : ''}>${d}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="ritual-builder__field">
          <label>${copy.fieldLabels.frequency}</label>
          <select id="ritual-frequency" class="engagement-select">
            ${frequencyOptions
              .map(
                ([v, l]) =>
                  `<option value="${v}" ${ritual.frequency === v ? 'selected' : ''}>${l}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      <div class="ritual-builder__field">
        <label>${copy.fieldLabels.time}</label>
        <div class="ritual-builder__time-options">
          ${timeOptions
            .map(
              (opt) => `
            <button
              class="ritual-builder__time-btn ${ritual.preferredTime === opt ? 'ritual-builder__time-btn--active' : ''}"
              data-time="${opt}"
              type="button"
            >
              ${opt.charAt(0).toUpperCase() + opt.slice(1)}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="ritual-builder__actions" role="button" tabindex="0">
      <button aria-label="${t('accessibility.copy')}" class="engagement-btn-primary" type="button">${copy.buttons.preview}</button>
    </div>
  `;

  wrapper.querySelector('.engagement-close-btn')?.addEventListener('click', handlers.onClose);
  wrapper.querySelector('.engagement-back-btn')?.addEventListener('click', handlers.onBack);

  const nameInput = wrapper.querySelector('#ritual-name') as HTMLInputElement;
  const descInput = wrapper.querySelector('#ritual-desc') as HTMLTextAreaElement;
  const durationSelect = wrapper.querySelector('#ritual-duration') as HTMLSelectElement;
  const frequencySelect = wrapper.querySelector('#ritual-frequency') as HTMLSelectElement;

  nameInput?.addEventListener('input', () => {
    ritual.name = nameInput.value;
  });
  descInput?.addEventListener('input', () => {
    ritual.description = descInput.value;
  });
  durationSelect?.addEventListener('change', () => {
    ritual.duration = durationSelect.value;
  });
  frequencySelect?.addEventListener('change', () => {
    ritual.frequency = frequencySelect.value as CustomRitual['frequency'];
  });

  wrapper.querySelectorAll('.ritual-builder__time-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      ritual.preferredTime = (btn as HTMLElement).dataset.time as CustomRitual['preferredTime'];
      wrapper
        .querySelectorAll('.ritual-builder__time-btn')
        .forEach((b) => b.classList.remove('ritual-builder__time-btn--active'));
      btn.classList.add('ritual-builder__time-btn--active');
    });
  });

  wrapper.querySelector('.engagement-btn-primary')?.addEventListener('click', () => {
    if (!ritual.name.trim()) {
      nameInput.focus();
      nameInput.classList.add('ritual-builder__input--error');
      return;
    }
    handlers.onNext();
  });
}
