/**
 * Ritual Builder Step 2: Calendar Scheduling & Time Suggestions
 *
 * @module ritual-builder/step-calendar
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import {
  createAnimationConfig,
  ICONS,
  renderBackButton,
  renderCloseButton,
} from '../engagement-components.js';
import { builderCopy } from './copy-and-templates.js';
import {
  formatTime,
  parseDurationToMinutes,
  type CustomRitual,
  type TimeSuggestion,
} from './types.js';

const log = createLogger('RitualBuilderUI');

export async function fetchRitualTimeSuggestions(ritual: CustomRitual): Promise<TimeSuggestion[]> {
  try {
    const durationMinutes = parseDurationToMinutes(ritual.duration);
    const params = new URLSearchParams({
      durationMinutes: String(durationMinutes),
      preferredTime: ritual.preferredTime,
      frequency: ritual.frequency,
    });
    const response = await apiGet<{ suggestions?: TimeSuggestion[] }>(
      `/api/practices/time-suggestions?${params}`
    );
    return response.ok && response.data ? (response.data.suggestions ?? []) : [];
  } catch (err) {
    log.warn('Time suggestions failed', err);
    return [];
  }
}

export interface CalendarStepContext {
  ritual: CustomRitual;
  timeSuggestions: TimeSuggestion[];
  loadingSuggestions: boolean;
  onClose: () => void;
  onBack: () => void;
  onToggleSchedule: (enabled: boolean) => void;
  onFetchSuggestions: () => Promise<void>;
  onSkipCalendar: () => void;
  onPreview: () => void;
}

function bindCalendarStepHandlers(wrapper: HTMLElement, ctx: CalendarStepContext): void {
  wrapper.querySelector('.engagement-close-btn')?.addEventListener('click', ctx.onClose);
  wrapper.querySelector('.engagement-back-btn')?.addEventListener('click', ctx.onBack);

  const scheduleToggle = wrapper.querySelector<HTMLInputElement>('#schedule-toggle');
  scheduleToggle?.addEventListener('change', () => {
    ctx.onToggleSchedule(scheduleToggle.checked);
  });

  const timeInput = wrapper.querySelector<HTMLInputElement>('#specific-time');
  timeInput?.addEventListener('change', () => {
    if (timeInput.value) {
      const timeParts = timeInput.value.split(':').map(Number);
      const hours = timeParts[0] ?? 0;
      const minutes = timeParts[1] ?? 0;
      if (!isNaN(hours) && !isNaN(minutes)) {
        ctx.ritual.specificTime = { hour: hours, minute: minutes };
      }
    } else {
      ctx.ritual.specificTime = undefined;
    }
  });

  wrapper.querySelector('.ritual-builder__suggest-btn')?.addEventListener('click', () => {
    void ctx.onFetchSuggestions();
  });

  wrapper.querySelectorAll('.ritual-builder__suggestion-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hour = parseInt((btn as HTMLElement).dataset.hour || '0', 10);
      const minute = parseInt((btn as HTMLElement).dataset.minute || '0', 10);
      ctx.ritual.specificTime = { hour, minute };

      if (timeInput) {
        timeInput.value = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      }

      wrapper
        .querySelectorAll('.ritual-builder__suggestion-item')
        .forEach((b) => b.classList.remove('ritual-builder__suggestion-item--selected'));
      btn.classList.add('ritual-builder__suggestion-item--selected');
    });
  });

  wrapper.querySelectorAll('.ritual-builder__reminder-option input').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const checked = wrapper.querySelectorAll('.ritual-builder__reminder-option input:checked');
      ctx.ritual.reminderMinutes = Array.from(checked).map((c) =>
        parseInt((c as HTMLInputElement).value, 10)
      );
    });
  });

  wrapper.querySelector('.engagement-btn-secondary')?.addEventListener('click', ctx.onSkipCalendar);
  wrapper.querySelector('.engagement-btn-primary')?.addEventListener('click', ctx.onPreview);
}

export function renderCalendarStep(wrapper: HTMLElement, ctx: CalendarStepContext): void {
  const copy = builderCopy();
  const { ritual, timeSuggestions, loadingSuggestions } = ctx;

  const reminderOptions = [
    { value: 5, label: t('rituals.reminders.5min', '5 min before') },
    { value: 15, label: t('rituals.reminders.15min', '15 min before') },
    { value: 30, label: t('rituals.reminders.30min', '30 min before') },
    { value: 60, label: t('rituals.reminders.1hour', '1 hour before') },
  ];

  const timeValue = ritual.specificTime
    ? `${String(ritual.specificTime.hour).padStart(2, '0')}:${String(ritual.specificTime.minute).padStart(2, '0')}`
    : '';

  wrapper.innerHTML = `
    <header class="ritual-builder__header">
      ${renderBackButton(copy.buttons.back)}
      <h2>${copy.calendarTitle}</h2>
      ${renderCloseButton(copy.buttons.close)}
    </header>

    <div class="ritual-builder__form">
      <div class="ritual-builder__calendar-toggle" role="button" tabindex="0">
        <label class="ritual-builder__toggle-container">
          <input type="checkbox" id="schedule-toggle" ${ritual.scheduleInCalendar ? 'checked' : ''} />
          <span class="ritual-builder__toggle-slider" role="button" tabindex="0"></span>
          <span class="ritual-builder__toggle-label" role="button" tabindex="0">${copy.fieldLabels.scheduleInCalendar}</span>
        </label>
        <p class="ritual-builder__toggle-hint">
          ${ritual.scheduleInCalendar ? copy.calendar.enabled : copy.calendar.disabled}
        </p>
      </div>

      <div class="ritual-builder__calendar-options ${ritual.scheduleInCalendar ? '' : 'ritual-builder__calendar-options--hidden'}">
        <div class="ritual-builder__field">
          <label>${copy.fieldLabels.specificTime}</label>
          <div class="ritual-builder__time-picker">
            <input
              type="time"
              id="specific-time"
              class="engagement-input"
              value="${timeValue}"
            />
            <button aria-label="${t('accessibility.copy')}" type="button" class="engagement-btn-secondary ritual-builder__suggest-btn">
              ${ICONS.clock}
              ${copy.buttons.suggestTimes}
            </button>
          </div>
        </div>

        <div class="ritual-builder__suggestions ${timeSuggestions.length > 0 || loadingSuggestions ? '' : 'ritual-builder__suggestions--hidden'}">
          ${
            loadingSuggestions
              ? `<div class="ritual-builder__loading">${copy.calendar.loadingSuggestions}</div>`
              : timeSuggestions.length > 0
                ? `
            <p class="ritual-builder__suggestion-hint">${copy.calendar.suggestion}</p>
            <div class="ritual-builder__suggestion-list">
              ${timeSuggestions
                .slice(0, 3)
                .map(
                  (s, i) => `
                <button type="button" class="ritual-builder__suggestion-item" data-hour="${s.hour}" data-minute="${s.minute}" data-index="${i}">
                  <span class="ritual-builder__suggestion-time">${formatTime(s.hour, s.minute)}</span>
                  <span class="ritual-builder__suggestion-day">${s.dayOfWeek}</span>
                  <span class="ritual-builder__suggestion-reason">${s.reasoning}</span>
                </button>
              `
                )
                .join('')}
            </div>
          `
                : ''
          }
        </div>

        <div class="ritual-builder__field">
          <label>${copy.fieldLabels.reminders}</label>
          <div class="ritual-builder__reminder-options">
            ${reminderOptions
              .map(
                (opt) => `
              <label class="ritual-builder__reminder-option">
                <input
                  type="checkbox"
                  value="${opt.value}"
                  ${ritual.reminderMinutes?.includes(opt.value) ? 'checked' : ''}
                />
                <span>${opt.label}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>

    <div class="ritual-builder__actions" role="button" tabindex="0">
      <button aria-label="${t('accessibility.copy')}" class="engagement-btn-secondary" type="button">${copy.buttons.skipCalendar}</button>
      <button aria-label="${t('accessibility.copy')}" class="engagement-btn-primary" type="button">${copy.buttons.preview}</button>
    </div>
  `;

  bindCalendarStepHandlers(wrapper, ctx);

  if (!prefersReducedMotion()) {
    const options = wrapper.querySelector('.ritual-builder__calendar-options');
    if (options && ritual.scheduleInCalendar) {
      (options as HTMLElement).animate(
        [
          { opacity: 0, transform: 'translateY(-8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        createAnimationConfig(DURATION.MODERATE, EASING.EXPO_OUT)
      );
    }
  }
}
