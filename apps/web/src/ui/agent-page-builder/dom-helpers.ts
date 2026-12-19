/**
 * Safe DOM element builders, icon SVGs, and shell chrome for Agent Page Builder.
 *
 * @module agent-page-builder/dom-helpers
 */

import { t } from '../../i18n/index.js';
import { STEP_DESCRIPTIONS, STEP_LABELS, STEPS, type BuilderStep } from './types.js';

export function buildStepHeader(step: BuilderStep): HTMLElement {
  const stepHeader = createElement('div', { className: 'step-header' });
  stepHeader.appendChild(createElement('h3', { className: 'step-title' }, [t(STEP_LABELS[step])]));
  stepHeader.appendChild(
    createElement('p', { className: 'step-description' }, [t(STEP_DESCRIPTIONS[step])])
  );
  return stepHeader;
}

export const CLOSE_ICON_SVG = `
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path d="M15 5L5 15M5 5l10 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `;

export const UPLOAD_ICON_SVG = `
      <svg class="voice-upload-icon" viewBox="0 0 48 48" fill="none">
        <path d="M24 4v28M12 18l12 14 12-14" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 36v4a4 4 0 004 4h24a4 4 0 004-4v-4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      </svg>
    `;

export function buildDialogHeader(onClose: () => void): HTMLElement {
  const header = createElement('header', { className: 'builder-header' });
  header.appendChild(
    createElement('h2', { className: 'builder-title', id: 'builder-title' }, [
      t('agentPageBuilder.title'),
    ])
  );
  const closeBtn = createElement('button', {
    className: 'builder-close',
    'aria-label': t('common.close'),
  });
  closeBtn.appendChild(createSvgElement(CLOSE_ICON_SVG));
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);
  return header;
}

export function buildProgressBar(
  currentStep: BuilderStep,
  completedSteps: ReadonlySet<BuilderStep>,
  onSelectStep: (step: BuilderStep) => void
): HTMLElement {
  const progress = createElement('div', { className: 'builder-progress' });
  STEPS.forEach((step) => {
    const classes = ['progress-step'];
    if (step === currentStep) classes.push('active');
    if (completedSteps.has(step)) classes.push('completed');
    const stepEl = createElement('div', { className: classes.join(' '), 'data-step': step });
    stepEl.appendChild(createElement('div', { className: 'progress-dot' }));
    stepEl.appendChild(
      createElement('span', { className: 'progress-label' }, [t(STEP_LABELS[step])])
    );
    stepEl.addEventListener('click', () => onSelectStep(step));
    progress.appendChild(stepEl);
  });
  return progress;
}

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  children?: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'className') {
        el.className = value;
      } else {
        el.setAttribute(key, value);
      }
    });
  }
  if (children) {
    children.forEach((child) => {
      if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else {
        el.appendChild(child);
      }
    });
  }
  return el;
}

export function createSvgElement(svg: string): SVGElement {
  const template = document.createElement('template');
  template.innerHTML = svg.trim();
  return template.content.firstChild as SVGElement;
}

export function createFormGroup(
  label: string,
  id: string,
  type: string,
  value: string,
  placeholder: string,
  hint: string
): HTMLElement {
  const group = createElement('div', { className: 'form-group' });
  group.appendChild(createElement('label', { className: 'form-label', for: id }, [label]));
  group.appendChild(
    createElement('input', {
      type,
      id,
      className: 'form-input',
      placeholder,
      value,
    })
  );
  group.appendChild(createElement('p', { className: 'form-hint' }, [hint]));
  return group;
}

export function createFormGroupTextarea(
  label: string,
  id: string,
  value: string,
  placeholder: string,
  hint: string
): HTMLElement {
  const group = createElement('div', { className: 'form-group' });
  group.appendChild(createElement('label', { className: 'form-label', for: id }, [label]));
  const textarea = createElement(
    'textarea',
    {
      id,
      className: 'form-input form-textarea',
      placeholder,
    },
    [value]
  );
  group.appendChild(textarea);
  group.appendChild(createElement('p', { className: 'form-hint' }, [hint]));
  return group;
}
