/**
 * Vibe Controller Temperature Section & Ecobee PIN Dialog
 *
 * @module vibe-controller/sections-climate
 */

import { t } from '../../i18n/index.js';
import { createElement, createSvgIcon, ICONS } from './dom-helpers.js';
import {
  formatTargetTemperature,
  formatTemperature,
  type LoadingState,
  type VibeState,
} from './types.js';

export interface TemperatureSectionHandlers {
  state: VibeState;
  loadingState: LoadingState;
  showingSetup: boolean;
  onShowSetup: () => void;
  onHideSetup: () => void;
  onConnectEcobee: () => Promise<void>;
  onAdjustTemperature: (delta: number) => Promise<void>;
}

function renderThermostatSetup(ctx: TemperatureSectionHandlers): HTMLElement {
  const setup = createElement('div', { className: 'vibe-setup' });

  const icon = createElement('div', { className: 'vibe-setup__icon' });
  icon.appendChild(createSvgIcon(ICONS.thermometer));
  setup.appendChild(icon);

  setup.appendChild(
    createElement('h3', { className: 'vibe-setup__title' }, [
      t('vibe.temperature.connectTitle', 'Connect Your Thermostat'),
    ])
  );
  setup.appendChild(
    createElement('p', { className: 'vibe-setup__desc' }, [
      t(
        'vibe.temperature.connectDescription',
        "Ferni can adjust your home's temperature to match your vibe. Choose your thermostat:"
      ),
    ])
  );

  const options = createElement('div', { className: 'vibe-setup__options' });
  const ecobeeOption = createElement('button', { className: 'vibe-setup__option' });
  const ecobeeIcon = createElement('div', { className: 'vibe-setup__option-icon' });
  ecobeeIcon.appendChild(createSvgIcon(ICONS.ecobee));
  ecobeeOption.appendChild(ecobeeIcon);

  const ecobeeInfo = createElement('div', { className: 'vibe-setup__option-info' });
  ecobeeInfo.appendChild(
    createElement('div', { className: 'vibe-setup__option-name' }, [
      t('vibe.providers.ecobee', 'Ecobee'),
    ])
  );
  ecobeeInfo.appendChild(
    createElement('div', { className: 'vibe-setup__option-desc' }, [
      t('vibe.providers.ecobeeDesc', 'Smart thermostat with room sensors'),
    ])
  );
  ecobeeOption.appendChild(ecobeeInfo);

  const ecobeeArrow = createElement('div', { className: 'vibe-setup__option-arrow' });
  ecobeeArrow.appendChild(createSvgIcon(ICONS.chevronRight));
  ecobeeOption.appendChild(ecobeeArrow);
  ecobeeOption.addEventListener('click', () => {
    void ctx.onConnectEcobee();
  });
  options.appendChild(ecobeeOption);
  setup.appendChild(options);

  const skipBtn = createElement('button', { className: 'vibe-setup__skip' }, [
    t('vibe.skipForNow', 'Skip for now'),
  ]);
  skipBtn.addEventListener('click', ctx.onHideSetup);
  setup.appendChild(skipBtn);

  return setup;
}

export function renderTemperatureSection(ctx: TemperatureSectionHandlers): HTMLElement {
  const section = createElement('div', { className: 'vibe-section' });

  const header = createElement('div', { className: 'vibe-section__header' });
  const iconWrapper = createElement('div', { className: 'vibe-section__icon' });
  iconWrapper.appendChild(createSvgIcon(ICONS.thermometer));
  header.appendChild(iconWrapper);
  header.appendChild(
    createElement('h3', { className: 'vibe-section__title' }, [
      t('vibe.temperature.title', 'Temperature'),
    ])
  );
  header.appendChild(
    createElement(
      'span',
      {
        className: `vibe-section__status ${ctx.state.temperature.connected ? 'vibe-section__status--connected' : ''}`,
      },
      [
        ctx.state.temperature.connected
          ? t('vibe.temperature.currentNow', '{temp} now', {
              temp: formatTemperature(ctx.state.temperature.current),
            })
          : t('vibe.notConnected', 'Not connected'),
      ]
    )
  );
  section.appendChild(header);

  if (ctx.showingSetup) {
    section.appendChild(renderThermostatSetup(ctx));
    return section;
  }

  if (!ctx.state.temperature.connected) {
    const notConnected = createElement('div', { className: 'vibe-not-connected' });
    const icon = createElement('div', { className: 'vibe-not-connected__icon' });
    icon.appendChild(createSvgIcon(ICONS.thermometer));
    notConnected.appendChild(icon);
    notConnected.appendChild(
      createElement('p', { className: 'vibe-not-connected__text' }, [
        t('vibe.temperature.notConnectedText', 'Connect your thermostat for comfort control'),
      ])
    );
    const isConnecting = ctx.loadingState.connectingThermostat;
    const connectBtn = createElement(
      'button',
      {
        className: `vibe-not-connected__btn ${isConnecting ? 'vibe-not-connected__btn--loading' : ''}`,
      },
      [
        isConnecting
          ? t('vibe.connecting', 'Connecting...')
          : t('vibe.temperature.connect', 'Connect Thermostat'),
      ]
    );
    connectBtn.addEventListener('click', ctx.onShowSetup);
    notConnected.appendChild(connectBtn);
    section.appendChild(notConnected);
    return section;
  }

  const tempDisplay = createElement('div', {
    className: `vibe-temp ${ctx.loadingState.adjustingTemperature ? 'vibe-control--loading' : ''}`,
  });

  const decreaseBtn = createElement(
    'button',
    {
      className: 'vibe-temp__btn',
      'aria-label': t('vibe.temperature.decrease', 'Decrease temperature'),
    },
    ['−']
  );
  decreaseBtn.addEventListener('click', () => {
    void ctx.onAdjustTemperature(-1);
  });
  tempDisplay.appendChild(decreaseBtn);

  const display = createElement('div', { className: 'vibe-temp__display' });
  display.appendChild(
    createElement('div', { className: 'vibe-temp__value' }, [
      formatTargetTemperature(ctx.state.temperature.target),
    ])
  );
  display.appendChild(
    createElement('div', { className: 'vibe-temp__label' }, [
      t('vibe.temperature.target', 'Target'),
    ])
  );
  tempDisplay.appendChild(display);

  const increaseBtn = createElement(
    'button',
    {
      className: 'vibe-temp__btn',
      'aria-label': t('vibe.temperature.increase', 'Increase temperature'),
    },
    ['+']
  );
  increaseBtn.addEventListener('click', () => {
    void ctx.onAdjustTemperature(1);
  });
  tempDisplay.appendChild(increaseBtn);

  section.appendChild(tempDisplay);
  return section;
}

let ecobeePinDialog: HTMLElement | null = null;

export function hideEcobeePinDialog(): void {
  if (ecobeePinDialog) {
    ecobeePinDialog.remove();
    ecobeePinDialog = null;
  }
}

export function showEcobeePinDialog(pin: string, expiresInMinutes: number): void {
  hideEcobeePinDialog();

  ecobeePinDialog = createElement('div', { className: 'ecobee-pin-dialog' });
  const card = createElement('div', { className: 'ecobee-pin-card' });

  card.appendChild(createElement('h3', {}, [t('vibe.ecobee.connectTitle', 'Connect Ecobee')]));
  card.appendChild(
    createElement('p', { className: 'ecobee-pin-card__instructions' }, [
      t('vibe.ecobee.enterPin', 'Enter this PIN at ecobee.com:'),
    ])
  );
  card.appendChild(createElement('div', { className: 'ecobee-pin-card__pin' }, [pin]));

  const steps = createElement('ol', { className: 'ecobee-pin-card__steps' });
  [
    t('vibe.ecobee.step1', 'Go to ecobee.com/consumerportal'),
    t('vibe.ecobee.step2', 'Click "Add Application"'),
    t('vibe.ecobee.step3', 'Enter the PIN above'),
  ].forEach((stepText) => {
    steps.appendChild(createElement('li', {}, [stepText]));
  });
  card.appendChild(steps);

  card.appendChild(
    createElement('p', { className: 'ecobee-pin-card__expires' }, [
      t('vibe.ecobee.pinExpires', 'PIN expires in {minutes} minutes', {
        minutes: String(expiresInMinutes),
      }),
    ])
  );

  const cancelBtn = createElement(
    'button',
    {
      className: 'ecobee-pin-card__cancel',
      'aria-label': t('common.cancel', 'Cancel'),
    },
    [t('common.cancel', 'Cancel')]
  );
  cancelBtn.addEventListener('click', hideEcobeePinDialog);
  card.appendChild(cancelBtn);

  ecobeePinDialog.appendChild(card);
  document.body.appendChild(ecobeePinDialog);
  cancelBtn.focus();
}
