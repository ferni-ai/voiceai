/**
 * Ritual Builder Step 0: Template Selection
 *
 * @module ritual-builder/step-template
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { escapeHtml, ICONS, renderCloseButton } from '../engagement-components.js';
import { builderCopy, ritualTemplates } from './copy-and-templates.js';
import type { RitualTemplate } from './types.js';

export interface TemplateStepHandlers {
  onClose: () => void;
  onSelectTemplate: (template: RitualTemplate) => void;
}

export function renderTemplateStep(wrapper: HTMLElement, handlers: TemplateStepHandlers): void {
  const templates = ritualTemplates();
  const copy = builderCopy();

  const templatesHtml = templates
    .map(
      (tmpl, i) => `
      <button class="ritual-builder__template-card" data-index="${i}" aria-label="${t('rituals.aria.chooseTemplate', { name: tmpl.humanName }, 'Choose {name}')}">
        <div class="ritual-builder__template-header">
          <span class="ritual-builder__template-icon">${ICONS[tmpl.icon]}</span>
          <div class="ritual-builder__template-title-row">
            <span class="ritual-builder__template-name">${escapeHtml(tmpl.humanName)}</span>
            ${
              tmpl.keystonePotential >= 75
                ? `
              <span class="ritual-builder__keystone-badge" title="${t('rituals.keystoneTooltip', 'Keystone habit - tends to cascade into other positive changes')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                ${t('rituals.keystone', 'Keystone')}
              </span>
            `
                : ''
            }
          </div>
        </div>
        <p class="ritual-builder__template-desc">${escapeHtml(tmpl.defaults.description || tmpl.outcomePreview)}</p>

        <div class="ritual-builder__tiny-hint">
          <span class="ritual-builder__tiny-label">${t('rituals.startTiny', 'Start tiny:')}</span>
          <span class="ritual-builder__tiny-text">${escapeHtml(tmpl.tinyVersion)}</span>
        </div>

        ${
          tmpl.defaults?.duration
            ? `
          <div class="ritual-builder__template-meta">
            ${ICONS.clock}
            <span>${tmpl.defaults.duration || '2 min'}</span>
          </div>
        `
            : ''
        }
      </button>
    `
    )
    .join('');

  wrapper.innerHTML = `
    <header class="ritual-builder__header">
      <h2>${copy.title}</h2>
      ${renderCloseButton(copy.buttons.close)}
    </header>

    <div class="ritual-builder__maya-intro">
      <div class="ritual-builder__maya-avatar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
        </svg>
      </div>
      <div class="ritual-builder__maya-message">
        <p class="ritual-builder__maya-text">
          ${t('rituals.mayaIntro', "The best practice is one you'll actually do. Start smaller than you think—")}
          <em>${t('rituals.mayaIntroEmphasis', 'tiny habits compound into transformation')}</em>.
        </p>
      </div>
    </div>

    <div class="ritual-builder__templates-list">
      ${templatesHtml}
    </div>

    <div class="ritual-builder__bth-footer">
      <span class="ritual-builder__bth-icon" aria-hidden="true">${ICONS.sparkles.replace('<svg ', '<svg width="14" height="14" ')}</span>
      <span class="ritual-builder__bth-text">
        ${t('rituals.bthFooter', "I'll learn your patterns and find the perfect time for your practice.")}
      </span>
    </div>
  `;

  wrapper.querySelector('.engagement-close-btn')?.addEventListener('click', handlers.onClose);

  wrapper.querySelectorAll('.ritual-builder__template-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = parseInt((btn as HTMLElement).dataset.index || '0', 10);
      const template = templates[index];
      if (template) handlers.onSelectTemplate(template);
    });
  });

  if (!prefersReducedMotion()) {
    wrapper.querySelectorAll('.ritual-builder__template-card').forEach((el, i) => {
      (el as HTMLElement).style.opacity = '0';
      (el as HTMLElement).animate(
        [
          { opacity: 0, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration: DURATION.MODERATE,
          easing: EASING.SPRING,
          delay: DURATION.FASTER + i * DURATION.FAST_PRESS,
          fill: 'forwards',
        }
      );
    });
  }
}
