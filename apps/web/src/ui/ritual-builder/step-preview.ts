/**
 * Ritual Builder Step 3: Preview & Habit Loop Visualization
 *
 * @module ritual-builder/step-preview
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import {
  escapeHtml,
  ICONS,
  renderBackButton,
  renderCloseButton,
} from '../engagement-components.js';
import { builderCopy } from './copy-and-templates.js';
import { formatTime, type CustomRitual, type RitualTemplate } from './types.js';

export interface PreviewStepHandlers {
  onClose: () => void;
  onBack: () => void;
  onEdit: () => void;
  onSave: () => void;
}

function buildCalendarBadgeHtml(ritual: CustomRitual): string {
  if (!ritual.scheduleInCalendar) return '';
  return `
    <div class="ritual-builder__preview-calendar">
      <span class="ritual-builder__preview-calendar-badge">
        ${ICONS.calendar}
        ${t('rituals.preview.onCalendar', 'On your calendar')}
      </span>
      ${
        ritual.specificTime
          ? `<span class="ritual-builder__preview-calendar-time">
              ${formatTime(ritual.specificTime.hour, ritual.specificTime.minute)}
            </span>`
          : ''
      }
      ${
        ritual.reminderMinutes?.length
          ? `<span class="ritual-builder__preview-calendar-reminder">
              ${t(
                'rituals.preview.reminderBefore',
                {
                  minutes: ritual.reminderMinutes.includes(5)
                    ? '5'
                    : String(ritual.reminderMinutes[0]),
                },
                'Reminder {minutes} min before'
              )}
            </span>`
          : ''
      }
    </div>
  `;
}

function buildTemplateInsightsHtml(template: RitualTemplate | null): string {
  if (!template) return '';

  const habitLoopHtml = template.habitLoop
    ? `
    <div class="ritual-builder__habit-loop">
      <h4 class="ritual-builder__habit-loop-title">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4"/>
        </svg>
        ${t('rituals.preview.habitLoop', 'Your habit loop')}
      </h4>
      <div class="ritual-builder__loop-steps">
        <div class="ritual-builder__loop-step">
          <span class="ritual-builder__loop-badge ritual-builder__loop-badge--cue">${t('rituals.preview.cue', 'Cue')}</span>
          <span class="ritual-builder__loop-text">${escapeHtml(template.habitLoop.cue)}</span>
        </div>
        <div class="ritual-builder__loop-arrow">→</div>
        <div class="ritual-builder__loop-step">
          <span class="ritual-builder__loop-badge ritual-builder__loop-badge--routine">${t('rituals.preview.routine', 'Routine')}</span>
          <span class="ritual-builder__loop-text">${escapeHtml(template.habitLoop.routine)}</span>
        </div>
        <div class="ritual-builder__loop-arrow">→</div>
        <div class="ritual-builder__loop-step">
          <span class="ritual-builder__loop-badge ritual-builder__loop-badge--reward">${t('rituals.preview.reward', 'Reward')}</span>
          <span class="ritual-builder__loop-text">${escapeHtml(template.habitLoop.reward)}</span>
        </div>
      </div>
    </div>
  `
    : '';

  const outcomeHtml = template.outcomePreview
    ? `
    <div class="ritual-builder__outcome-preview">
      <div class="ritual-builder__outcome-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
          <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>
        </svg>
      </div>
      <div class="ritual-builder__outcome-content">
        <span class="ritual-builder__outcome-label">${t('rituals.preview.whatToExpect', 'What to expect')}</span>
        <span class="ritual-builder__outcome-text">${escapeHtml(template.outcomePreview)}</span>
      </div>
    </div>
  `
    : '';

  const mayaGuidanceHtml = template.mayaGuidance
    ? `
    <div class="ritual-builder__maya-guidance">
      <div class="ritual-builder__maya-mini">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83"/>
        </svg>
      </div>
      <p class="ritual-builder__maya-note">${escapeHtml(template.mayaGuidance)}</p>
    </div>
  `
    : '';

  return `${habitLoopHtml}${outcomeHtml}${mayaGuidanceHtml}`;
}

export function renderPreviewStep(
  wrapper: HTMLElement,
  ritual: CustomRitual,
  template: RitualTemplate | null,
  handlers: PreviewStepHandlers
): void {
  const copy = builderCopy();
  const frequencyLabel = {
    daily: t('rituals.frequency.daily', 'Every day'),
    weekday: t('rituals.frequency.weekday', 'Weekdays'),
    weekend: t('rituals.frequency.weekend', 'Weekends'),
    weekly: t('rituals.frequency.weekly', 'Weekly'),
  }[ritual.frequency];

  const timeLabel = ritual.preferredTime.charAt(0).toUpperCase() + ritual.preferredTime.slice(1);

  wrapper.innerHTML = `
    <header class="ritual-builder__header">
      ${renderBackButton(copy.buttons.back)}
      <h2>${copy.previewTitle}</h2>
      ${renderCloseButton(copy.buttons.close)}
    </header>

    <div class="ritual-builder__preview">
      <div class="ritual-builder__preview-card ${ritual.scheduleInCalendar ? 'ritual-builder__preview-card--calendar' : ''}">
        <div class="ritual-builder__preview-header">
          <h3>${escapeHtml(ritual.name)}</h3>
          ${
            template && template.keystonePotential >= 75
              ? `
            <span class="ritual-builder__preview-keystone">
              <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" width="12" height="12">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
              ${t('rituals.keystone', 'Keystone')}
            </span>
          `
              : ''
          }
        </div>
        <p class="ritual-builder__preview-desc">${escapeHtml(ritual.description) || t('rituals.preview.noDescription', 'No description yet')}</p>
        <div class="ritual-builder__preview-meta">
          <span class="ritual-builder__preview-tag">
            ${ICONS.clock}
            ${ritual.duration}
          </span>
          <span class="ritual-builder__preview-tag">
            ${ICONS.calendar}
            ${frequencyLabel}
          </span>
          <span class="ritual-builder__preview-tag">
            ${ICONS.sunny}
            ${timeLabel}
          </span>
        </div>
        ${buildCalendarBadgeHtml(ritual)}
      </div>

      ${buildTemplateInsightsHtml(template)}
    </div>

    <div class="ritual-builder__actions" role="button" tabindex="0">
      <button aria-label="${t('accessibility.edit')}" class="engagement-btn-secondary" type="button">${copy.buttons.edit}</button>
      <button aria-label="${t('accessibility.copy')}" class="engagement-btn-primary" type="button">${copy.buttons.save}</button>
    </div>
  `;

  wrapper.querySelector('.engagement-close-btn')?.addEventListener('click', handlers.onClose);
  wrapper.querySelector('.engagement-back-btn')?.addEventListener('click', handlers.onBack);
  wrapper.querySelector('.engagement-btn-secondary')?.addEventListener('click', handlers.onEdit);
  wrapper.querySelector('.engagement-btn-primary')?.addEventListener('click', handlers.onSave);

  if (!prefersReducedMotion()) {
    const sections = wrapper.querySelectorAll('.ritual-builder__preview > *');
    sections.forEach((section, i) => {
      (section as HTMLElement).style.opacity = '0';
      (section as HTMLElement).animate(
        [
          { opacity: 0, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration: DURATION.MODERATE,
          easing: EASING.SPRING,
          delay: i * DURATION.FAST_PRESS,
          fill: 'forwards',
        }
      );
    });
  }
}
