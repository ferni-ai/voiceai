/**
 * Smart Home Settings Philips Hue Setup & Celebration View
 *
 * @module smart-home-settings/setup-hue
 */

import { t } from '../../i18n/index.js';
import { canPairHueLocally, renderHueWebUnavailable } from '../hue-web-pairing.js';
import { toast } from '../whisper.ui.js';
import { appendStepIndicator, createElement, createIcon } from './dom.js';

function renderSuccessState(parentContainer: HTMLElement, name: string, onDone: () => void): void {
  const success = createElement('div', { className: 'smart-home-settings__success' });

  const iconDiv = createElement('div', { className: 'smart-home-settings__success-icon' });
  const icon = createIcon('check');
  if (icon) iconDiv.appendChild(icon);
  success.appendChild(iconDiv);

  success.appendChild(
    createElement('h4', {
      className: 'smart-home-settings__success-title',
      textContent: t('smarthome.connectedName', { name }),
    })
  );

  success.appendChild(
    createElement('p', {
      className: 'smart-home-settings__success-message',
      textContent: t('smarthome.setupDone'),
    })
  );

  const btn = createElement('button', {
    className: 'smart-home-settings__btn smart-home-settings__btn--primary',
  });
  const sparklesIcon = createIcon('sparkles');
  if (sparklesIcon) btn.appendChild(sparklesIcon);
  btn.appendChild(createElement('span', { textContent: 'Done' }));
  btn.addEventListener('click', onDone);
  success.appendChild(btn);

  parentContainer.appendChild(success);
}

export function renderHueSetup(
  parent: HTMLElement,
  setupStep: number,
  hueBridgeIp: string,
  actions: {
    onBridgeIpChange: (ip: string) => void;
    onBridgeFound: () => void;
    onPair: () => Promise<void>;
    onDone: () => void;
  }
): void {
  if (!canPairHueLocally()) return renderHueWebUnavailable(parent);

  appendStepIndicator(parent, 3, setupStep);

  const content = createElement('div', { className: 'smart-home-settings__step-content' });

  if (setupStep === 0) {
    const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
    const icon = createIcon('wifi');
    if (icon) iconDiv.appendChild(icon);
    content.appendChild(iconDiv);

    content.appendChild(
      createElement('h4', {
        className: 'smart-home-settings__step-title',
        textContent: t('smarthome.hueSetup.findTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.hueSetup.findText'),
      })
    );

    const inputGroup = createElement('div', { className: 'smart-home-settings__input-group' });
    inputGroup.appendChild(
      createElement('label', {
        className: 'smart-home-settings__input-label',
        textContent: t('smarthome.hueSetup.ipLabel'),
      })
    );
    const input = createElement('input', {
      className: 'smart-home-settings__input',
      attributes: { type: 'text', placeholder: t('smarthome.hueSetup.ipPlaceholder') },
    });
    if (hueBridgeIp) input.value = hueBridgeIp;
    inputGroup.appendChild(input);

    inputGroup.appendChild(
      createElement('p', {
        className: 'smart-home-settings__hint',
        textContent: t('smarthome.hueSetup.ipHint'),
      })
    );
    content.appendChild(inputGroup);

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
    });
    btn.textContent = t('ui.smarthomesettings.findBridge');
    btn.addEventListener('click', () => {
      void (async () => {
        const ip = input.value.trim();
        if (!ip) {
          toast.warning(t('toasts.enterBridgeIp'));
          return;
        }
        actions.onBridgeIpChange(ip);

        try {
          const response = await fetch(`http://${ip}/api/config`, {
            signal: AbortSignal.timeout(5000),
          });
          if (response.ok) {
            toast.success(t('toasts.bridgeFound'));
            actions.onBridgeFound();
          } else {
            toast.error(t('smarthome.hueSetup.cantReachIp'));
          }
        } catch {
          toast.error(t('smarthome.hueSetup.cantConnect'));
        }
      })();
    });
    content.appendChild(btn);
  } else if (setupStep === 1) {
    const iconDiv = createElement('div', { className: 'smart-home-settings__step-icon' });
    const icon = createIcon('link');
    if (icon) iconDiv.appendChild(icon);
    content.appendChild(iconDiv);

    content.appendChild(
      createElement('h4', {
        className: 'smart-home-settings__step-title',
        textContent: t('smarthome.hueSetup.pressTitle'),
      })
    );

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__step-description',
        textContent: t('smarthome.hueSetup.pressText'),
      })
    );

    const btn = createElement('button', {
      className: 'smart-home-settings__btn smart-home-settings__btn--primary',
    });
    btn.textContent = t('ui.smarthomesettings.iPressedIt');
    btn.addEventListener('click', () => {
      void actions.onPair();
    });
    content.appendChild(btn);

    content.appendChild(
      createElement('p', {
        className: 'smart-home-settings__hint',
        textContent: t('smarthome.hueSetup.pressHint'),
      })
    );
  } else if (setupStep === 2) {
    renderSuccessState(parent, t('smarthome.philipsHue'), actions.onDone);
    return;
  }

  parent.appendChild(content);
}
