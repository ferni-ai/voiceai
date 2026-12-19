/**
 * Smart Home Settings Ecobee Setup & Waiting Views
 *
 * @module smart-home-settings/setup-ecobee
 */

import { t } from '../../i18n/index.js';
import { stopEcobeeLinkPoll } from '../ecobee-link-poll.js';
import { toast } from '../whisper.ui.js';
import { appendStepIndicator, clearElement, createElement, createIcon } from './dom.js';

export function renderEcobeeSetup(
  parent: HTMLElement,
  setupStep: number,
  actions: {
    onNextStep: () => void;
    onConnect: (apiKey: string) => Promise<void>;
  }
): void {
  appendStepIndicator(parent, 2, setupStep);

  const content = createElement('div', { className: 'smart-home-settings__step-content' });

  if (setupStep === 0) {
    const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
    const icon = createIcon('thermometer');
    if (icon) iconDiv.appendChild(icon);
    content.appendChild(iconDiv);

    content.appendChild(
      createElement('h4', {
        className: 'smart-home-settings__step-title',
        textContent: t('smarthome.ecobeeSetup.getKeyTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.ecobeeSetup.getKeyText'),
      })
    );

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
      textContent: t('smarthome.ecobeeSetup.openPortal'),
    });
    btn.addEventListener('click', () => {
      window.open('https://www.ecobee.com/developers/', '_blank');
    });
    content.appendChild(btn);

    const hint = createElement('p', {
      className: 'smart-home-settings__hint',
      textContent: t('smarthome.ecobeeSetup.keySteps'),
    });
    hint.style.whiteSpace = 'pre-line';
    content.appendChild(hint);

    const nextBtn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--secondary',
      textContent: t('smarthome.ecobeeSetup.haveKey'),
    });
    nextBtn.style.marginTop = '16px';
    nextBtn.addEventListener('click', actions.onNextStep);
    content.appendChild(nextBtn);
  } else if (setupStep === 1) {
    const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
    const icon = createIcon('link');
    if (icon) iconDiv.appendChild(icon);
    content.appendChild(iconDiv);

    content.appendChild(
      createElement('h4', {
        className: 'smart-home-settings__step-title',
        textContent: t('smarthome.ecobeeSetup.connectTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.ecobeeSetup.connectText'),
      })
    );

    const inputGroup = createElement('div', { className: 'smart-home-settings__input-group' });
    inputGroup.appendChild(
      createElement('label', {
        className: 'smart-home-settings__input-label',
        textContent: t('smarthome.ecobeeSetup.keyLabel'),
      })
    );
    const input = createElement('input', {
      className: 'smart-home-settings__input',
      attributes: { type: 'text', placeholder: t('smarthome.apiKeyPlaceholder') },
    });
    inputGroup.appendChild(input);
    content.appendChild(inputGroup);

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
    });
    btn.textContent = t('ui.smarthomesettings.connectEcobee');
    btn.addEventListener('click', () => {
      const apiKey = input.value.trim();
      if (!apiKey) {
        toast.warning(t('toasts.enterApiKeyFirst'));
        return;
      }
      void actions.onConnect(apiKey);
    });
    content.appendChild(btn);
  }

  parent.appendChild(content);
}

export function renderEcobeeWaitingState(
  container: HTMLElement | null,
  onCancel: () => void
): void {
  const content = container?.querySelector('.smart-home-settings__content');
  if (!content) return;

  clearElement(content);

  const waiting = createElement('div', { className: 'smart-home-settings__step-content' });

  const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
  const icon = createIcon('thermometer');
  if (icon) iconDiv.appendChild(icon);
  waiting.appendChild(iconDiv);

  waiting.appendChild(
    createElement('h4', {
      className: 'smart-home-settings__step-title',
      textContent: t('smarthome.ecobeeSetup.waitingTitle'),
    })
  );

  waiting.appendChild(
    createElement('p', {
      className: 'smart-home-settings__step-description',
      textContent: t('smarthome.ecobeeSetup.waitingText'),
    })
  );

  const hint = createElement('p', {
    className: 'smart-home-settings__hint',
    textContent: t('smarthome.ecobeeSetup.waitingTip'),
  });
  waiting.appendChild(hint);

  const cancelBtn = createElement('button', {
    className: 'smart-home-settings__btn smart-home-settings__btn--secondary',
  });
  cancelBtn.textContent = t('ui.smarthomesettings.cancel');
  cancelBtn.addEventListener('click', () => {
    stopEcobeeLinkPoll();
    onCancel();
  });
  waiting.appendChild(cancelBtn);

  content.appendChild(waiting);
}
