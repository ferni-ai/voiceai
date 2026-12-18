/**
 * Custom Ritual Builder UI
 *
 * Thin facade orchestrating the 4-step ritual builder wizard and delegating
 * templates, step renderers, and verbatim styles to ./ritual-builder/.
 *
 * @module ritual-builder.ui
 */

import { DURATION, EASING, prefersReducedMotion } from '../config/animation-constants.js';
import { createAnimationConfig, injectSharedStyles } from './engagement-components.js';
import { builderCopy } from './ritual-builder/copy-and-templates.js';
import { fetchRitualTimeSuggestions, renderCalendarStep } from './ritual-builder/step-calendar.js';
import { renderDetailsStep } from './ritual-builder/step-details.js';
import { renderPreviewStep } from './ritual-builder/step-preview.js';
import { renderTemplateStep } from './ritual-builder/step-template.js';
import { getRitualCoreStyles } from './ritual-builder/styles-core.js';
import { getRitualMidnightStyles } from './ritual-builder/styles-midnight.js';
import { getRitualPreviewStyles } from './ritual-builder/styles-preview.js';
import { getRitualStepsStyles } from './ritual-builder/styles-steps.js';
import {
  createDefaultRitual,
  type CustomRitual,
  type RitualBuilderUICallbacks,
  type RitualCssTokens,
  type RitualTemplate,
  type TimeSuggestion,
} from './ritual-builder/types.js';

export type { CustomRitual, RitualBuilderUICallbacks, TimeSuggestion };

const RITUAL_CSS_TOKENS: RitualCssTokens = {
  c1: 'var(--persona-maya, #a67a6a)',
  c2: 'var(--persona-tint, rgba(166, 122, 106, 0.1))',
  c3: 'var(--color-semantic-success, #4caf50)',
  c4: 'var(--persona-peter, #3a6b73)',
  c5: 'var(--persona-jordan, #c4856a)',
  c6: 'rgba(44, 37, 32, 0.75)',
  c7: 'rgba(166, 122, 106, 0.08)',
  c8: '#8a635a',
  c9: 'rgba(166, 122, 106, 0.15)',
  c10: 'rgba(76, 175, 80, 0.1)',
  c11: 'rgba(58, 107, 115, 0.12)',
  c12: 'rgba(166, 122, 106, 0.12)',
  c13: 'rgba(196, 133, 106, 0.12)',
  c14: 'rgba(196, 133, 106, 0.08)',
  c15: 'rgba(196, 133, 106, 0.15)',
  c16: '#a86d55',
  c17: 'rgba(58, 107, 115, 0.2)',
  c18: 'rgba(166, 122, 106, 0.2)',
  c19: 'rgba(196, 133, 106, 0.2)',
  c20: 'rgba(166, 122, 106, 0.1)',
  imp: '!important',
};

class RitualBuilderUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: RitualBuilderUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private _isVisible = false;
  private currentStep = 0;
  private timeSuggestions: TimeSuggestion[] = [];
  private loadingSuggestions = false;
  private selectedTemplate: RitualTemplate | null = null;
  private ritual: CustomRitual = createDefaultRitual();

  initialize(): void {
    if (this.panel) return;
    this.cleanupOrphanedElements();
    injectSharedStyles();
    this.injectStyles();
    this.createPanel();
  }

  private cleanupOrphanedElements(): void {
    document.querySelectorAll('.ritual-builder').forEach((el) => el.remove());
    document.querySelectorAll('#ritual-builder-styles').forEach((el) => el.remove());
  }

  setCallbacks(callbacks: RitualBuilderUICallbacks): void {
    this.callbacks = callbacks;
  }

  show(): void {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.currentStep = 0;
    this.timeSuggestions = [];
    this.loadingSuggestions = false;
    this.selectedTemplate = null;
    this.ritual = createDefaultRitual();

    this.renderStep();
    this.panel.classList.add('ritual-builder--visible');
    this._isVisible = true;

    if (!prefersReducedMotion()) {
      this.wrapper.animate(
        [
          { opacity: 0, transform: 'scale(0.96) translateY(8px)' },
          { opacity: 1, transform: 'scale(1) translateY(0)' },
        ],
        createAnimationConfig(DURATION.MODERATE, EASING.EXPO_OUT)
      );
    }
  }

  hide(): void {
    if (!this.panel || !this.wrapper) return;

    if (!prefersReducedMotion()) {
      const anim = this.wrapper.animate(
        [
          { opacity: 1, transform: 'scale(1) translateY(0)' },
          { opacity: 0, transform: 'scale(0.98) translateY(8px)' },
        ],
        createAnimationConfig(DURATION.SLOW, EASING.STANDARD)
      );
      anim.onfinish = () => {
        this.panel?.classList.remove('ritual-builder--visible');
        this._isVisible = false;
        this.callbacks.onClose?.();
      };
    } else {
      this.panel.classList.remove('ritual-builder--visible');
      this._isVisible = false;
      this.callbacks.onClose?.();
    }
  }

  getIsVisible(): boolean {
    return this._isVisible;
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'ritual-builder';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', builderCopy().title);

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'ritual-builder__wrapper';
    this.panel.appendChild(this.wrapper);

    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.hide();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._isVisible) this.hide();
    });

    document.body.appendChild(this.panel);
  }

  private renderStep(): void {
    if (!this.wrapper) return;

    switch (this.currentStep) {
      case 0:
        renderTemplateStep(this.wrapper, {
          onClose: () => this.hide(),
          onSelectTemplate: (template) => {
            this.selectedTemplate = template;
            this.ritual = {
              ...this.ritual,
              name: template.name === 'Custom' ? '' : template.name,
              ...template.defaults,
            };
            this.currentStep = 1;
            this.renderStep();
          },
        });
        break;
      case 1:
        renderDetailsStep(this.wrapper, this.ritual, {
          onClose: () => this.hide(),
          onBack: () => {
            this.currentStep = 0;
            this.renderStep();
          },
          onNext: () => {
            this.currentStep = 2;
            this.renderStep();
          },
        });
        break;
      case 2:
        this.renderCalendar();
        break;
      case 3:
        renderPreviewStep(this.wrapper, this.ritual, this.selectedTemplate, {
          onClose: () => this.hide(),
          onBack: () => {
            this.currentStep = 2;
            this.renderStep();
          },
          onEdit: () => {
            this.currentStep = 1;
            this.renderStep();
          },
          onSave: () => {
            this.callbacks.onSave?.(this.ritual);
            this.hide();
          },
        });
        break;
    }
  }

  private renderCalendar(): void {
    if (!this.wrapper) return;
    renderCalendarStep(this.wrapper, {
      ritual: this.ritual,
      timeSuggestions: this.timeSuggestions,
      loadingSuggestions: this.loadingSuggestions,
      onClose: () => this.hide(),
      onBack: () => {
        this.currentStep = 1;
        this.renderStep();
      },
      onToggleSchedule: (enabled) => {
        this.ritual.scheduleInCalendar = enabled;
        this.renderCalendar();
      },
      onFetchSuggestions: () => this.fetchTimeSuggestions(),
      onSkipCalendar: () => {
        this.ritual.scheduleInCalendar = false;
        this.currentStep = 3;
        this.renderStep();
      },
      onPreview: () => {
        this.currentStep = 3;
        this.renderStep();
      },
    });
  }

  private async fetchTimeSuggestions(): Promise<void> {
    this.loadingSuggestions = true;
    this.renderCalendar();
    this.timeSuggestions = await fetchRitualTimeSuggestions(this.ritual);
    this.loadingSuggestions = false;
    this.renderCalendar();
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.id = 'ritual-builder-styles';
    this.styleElement.textContent = `${getRitualCoreStyles(RITUAL_CSS_TOKENS)}\n${getRitualStepsStyles(RITUAL_CSS_TOKENS)}\n${getRitualPreviewStyles(RITUAL_CSS_TOKENS)}\n${getRitualMidnightStyles(RITUAL_CSS_TOKENS)}`;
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

let instance: RitualBuilderUI | null = null;

export function getRitualBuilderUI(): RitualBuilderUI {
  if (!instance) instance = new RitualBuilderUI();
  return instance;
}

export function initRitualBuilderUI(): void {
  getRitualBuilderUI().initialize();
}

export function showRitualBuilder(): void {
  getRitualBuilderUI().show();
}

export default RitualBuilderUI;
