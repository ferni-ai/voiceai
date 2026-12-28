/**
 * Smart Home Settings LIFX & Sonos Setup Views
 *
 * @module smart-home-settings/setup-lifx-sonos
 */

import { t } from '../../i18n/index.js';
import { toast } from '../whisper.ui.js';
import { appendStepIndicator, createElement, createIcon } from './dom.js';

export function renderLifxSetup(
  parent: HTMLElement,
  setupStep: number,
  actions: {
    onNextStep: () => void;
    onConnect: (token: string) => Promise<void>;
  }
): void {
  appendStepIndicator(parent, 2, setupStep);

  const content = createElement('div', { className: 'smart-home-settings__step-content' });

  if (setupStep === 0) {
    const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
    const icon = createIcon('sun');
    if (icon) iconDiv.appendChild(icon);
    content.appendChild(iconDiv);

    content.appendChild(
      createElement('h4', {
        className: 'smart-home-settings__step-title',
        textContent: t('smarthome.lifxSetup.getTokenTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.lifxSetup.getTokenText'),
      })
    );

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
      textContent: t('smarthome.lifxSetup.openSettings'),
    });
    btn.addEventListener('click', () => {
      window.open('https://cloud.lifx.com/settings', '_blank');
    });
    content.appendChild(btn);

    const hint = createElement('p', {
      className: 'smart-home-settings__hint',
      textContent: t('smarthome.lifxSetup.tokenSteps'),
    });
    hint.style.whiteSpace = 'pre-line';
    content.appendChild(hint);

    const nextBtn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--secondary',
      textContent: t('smarthome.lifxSetup.haveToken'),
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
        textContent: t('smarthome.lifxSetup.connectTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.lifxSetup.connectText'),
      })
    );

    const inputGroup = createElement('div', { className: 'smart-home-settings__input-group' });
    inputGroup.appendChild(
      createElement('label', {
        className: 'smart-home-settings__input-label',
        textContent: t('smarthome.lifxSetup.tokenLabel'),
      })
    );
    const input = createElement('input', {
      className: 'smart-home-settings__input',
      attributes: { type: 'text', placeholder: t('smarthome.tokenPlaceholder') },
    });
    inputGroup.appendChild(input);
    content.appendChild(inputGroup);

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
    });
    btn.textContent = t('ui.smarthomesettings.connectLifx');
    btn.addEventListener('click', () => {
      const token = input.value.trim();
      if (!token) {
        toast.warning(t('toasts.enterTokenFirst'));
        return;
      }
      void actions.onConnect(token);
    });
    content.appendChild(btn);
  }

  parent.appendChild(content);
}

export function renderSonosSetup(parent: HTMLElement, onStartOAuth: () => Promise<void>): void {
  const content = createElement('div', { className: 'smart-home-settings__step-content' });

  const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
  const icon = createIcon('speaker');
  if (icon) iconDiv.appendChild(icon);
  content.appendChild(iconDiv);

  content.appendChild(
    createElement('h4', {
      className: 'smart-home-settings__step-title',
      textContent: t('smarthome.sonosSetup.title'),
    })
  );

  content.appendChild(
    createElement('p', {
      className: 'smart-home-settings__step-description',
      textContent: t('smarthome.sonosSetup.text'),
    })
  );

  const btn = createElement('button', {
    className: 'smart-home-settings__btn smart-home-settings__btn--primary',
    textContent: t('smarthome.sonosSetup.button'),
  });
  btn.addEventListener('click', () => {
    void onStartOAuth();
  });
  content.appendChild(btn);

  content.appendChild(
    createElement('p', {
      className: 'smart-home-settings__hint',
      textContent: t('smarthome.sonosSetup.hint'),
    })
  );

  parent.appendChild(content);
}
