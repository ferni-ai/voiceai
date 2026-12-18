/**
 * Vibe Controller Lights Section Renderer
 *
 * @module vibe-controller/sections-lights
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { createElement, createSvgIcon, ICONS } from './dom-helpers.js';
import type { LoadingState, VibeState } from './types.js';

export interface LightsSectionHandlers {
  state: VibeState;
  loadingState: LoadingState;
  showingSetup: boolean;
  onShowSetup: () => void;
  onHideSetup: () => void;
  onOpenSmartHome: () => Promise<void>;
  onSetBrightness: (brightness: number) => Promise<void>;
  onSetColorTemp: (colorTemp: number) => Promise<void>;
}

function renderLightsSetup(ctx: LightsSectionHandlers): HTMLElement {
  const setup = createElement('div', { className: 'vibe-setup' });

  const icon = createElement('div', { className: 'vibe-setup__icon' });
  icon.appendChild(createSvgIcon(ICONS.sun));
  setup.appendChild(icon);

  setup.appendChild(
    createElement('h3', { className: 'vibe-setup__title' }, [
      t('vibe.lights.connectTitle', 'Connect Your Lights'),
    ])
  );
  setup.appendChild(
    createElement('p', { className: 'vibe-setup__desc' }, [
      t(
        'vibe.lights.connectDescription',
        "Ferni can control your smart lights to set the perfect ambiance. Choose how you'd like to connect:"
      ),
    ])
  );

  const options = createElement('div', { className: 'vibe-setup__options' });
  const hueOption = createElement('button', { className: 'vibe-setup__option' });
  const hueIcon = createElement('div', { className: 'vibe-setup__option-icon' });
  hueIcon.appendChild(createSvgIcon(ICONS.hue));
  hueOption.appendChild(hueIcon);

  const hueInfo = createElement('div', { className: 'vibe-setup__option-info' });
  hueInfo.appendChild(
    createElement('div', { className: 'vibe-setup__option-name' }, [
      t('vibe.providers.hueOrLifx', 'Philips Hue or LIFX'),
    ])
  );
  hueInfo.appendChild(
    createElement('div', { className: 'vibe-setup__option-desc' }, [
      t('vibe.providers.hueOrLifxDesc', 'Set up in Your Home settings'),
    ])
  );
  hueOption.appendChild(hueInfo);

  const hueArrow = createElement('div', { className: 'vibe-setup__option-arrow' });
  hueArrow.appendChild(createSvgIcon(ICONS.chevronRight));
  hueOption.appendChild(hueArrow);
  hueOption.addEventListener('click', () => {
    void ctx.onOpenSmartHome();
  });
  options.appendChild(hueOption);
  setup.appendChild(options);

  const skipBtn = createElement('button', { className: 'vibe-setup__skip' }, [
    t('vibe.skipForNow', 'Skip for now'),
  ]);
  skipBtn.addEventListener('click', ctx.onHideSetup);
  setup.appendChild(skipBtn);

  return setup;
}

export function renderLightsSection(ctx: LightsSectionHandlers): HTMLElement {
  const section = createElement('div', { className: 'vibe-section' });

  const header = createElement('div', { className: 'vibe-section__header' });
  const iconWrapper = createElement('div', { className: 'vibe-section__icon' });
  iconWrapper.appendChild(createSvgIcon(ICONS.sun));
  header.appendChild(iconWrapper);
  header.appendChild(
    createElement('h3', { className: 'vibe-section__title' }, [t('vibe.lights.title', 'Lights')])
  );
  header.appendChild(
    createElement(
      'span',
      {
        className: `vibe-section__status ${ctx.state.lights.connected ? 'vibe-section__status--connected' : ''}`,
      },
      [
        ctx.state.lights.connected
          ? t('vibe.connected', 'Connected')
          : t('vibe.notConnected', 'Not connected'),
      ]
    )
  );
  section.appendChild(header);

  if (ctx.showingSetup) {
    section.appendChild(renderLightsSetup(ctx));
    return section;
  }

  if (!ctx.state.lights.connected) {
    const notConnected = createElement('div', { className: 'vibe-not-connected' });
    const icon = createElement('div', { className: 'vibe-not-connected__icon' });
    icon.appendChild(createSvgIcon(ICONS.sun));
    notConnected.appendChild(icon);
    notConnected.appendChild(
      createElement('p', { className: 'vibe-not-connected__text' }, [
        t('vibe.lights.notConnectedText', 'Connect your smart lights to control ambiance'),
      ])
    );
    const isConnecting = ctx.loadingState.connectingLights;
    const connectBtn = createElement(
      'button',
      {
        className: `vibe-not-connected__btn ${isConnecting ? 'vibe-not-connected__btn--loading' : ''}`,
      },
      [
        isConnecting
          ? t('vibe.connecting', 'Connecting...')
          : t('vibe.lights.connect', 'Connect Lights'),
      ]
    );
    connectBtn.addEventListener('click', ctx.onShowSetup);
    notConnected.appendChild(connectBtn);
    section.appendChild(notConnected);
    return section;
  }

  const brightnessControl = createElement('div', {
    className: `vibe-control ${ctx.loadingState.adjustingBrightness ? 'vibe-control--loading' : ''}`,
  });
  brightnessControl.appendChild(
    createElement('span', { className: 'vibe-control__label' }, [
      t('vibe.lights.brightness', 'Brightness'),
    ])
  );
  const brightnessSlider = createElement('input', {
    className: 'vibe-control__slider',
    type: 'range',
    min: '0',
    max: '100',
    value: String(ctx.state.lights.brightness),
    'aria-label': t('vibe.lights.brightness', 'Brightness'),
  });
  const brightnessValue = createElement('span', { className: 'vibe-control__value' }, [
    `${ctx.state.lights.brightness}%`,
  ]);

  let brightnessTimeout: ReturnType<typeof setTimeout> | null = null;
  brightnessSlider.addEventListener('input', () => {
    ctx.state.lights.brightness = parseInt(brightnessSlider.value, 10);
    brightnessValue.textContent = `${ctx.state.lights.brightness}%`;
    if (brightnessTimeout) clearTimeout(brightnessTimeout);
    brightnessTimeout = setTimeout(() => {
      void ctx.onSetBrightness(ctx.state.lights.brightness);
    }, DURATION.FAST);
  });

  brightnessControl.appendChild(brightnessSlider);
  brightnessControl.appendChild(brightnessValue);
  section.appendChild(brightnessControl);

  const tempControl = createElement('div', {
    className: `vibe-control ${ctx.loadingState.adjustingColorTemp ? 'vibe-control--loading' : ''}`,
  });
  tempControl.appendChild(
    createElement('span', { className: 'vibe-control__label' }, [t('vibe.lights.warmth', 'Warmth')])
  );
  const tempSlider = createElement('input', {
    className: 'vibe-control__slider',
    type: 'range',
    min: '2700',
    max: '6500',
    value: String(ctx.state.lights.colorTemp),
    'aria-label': t('vibe.lights.colorTemperature', 'Color temperature'),
  });

  const getWarmthLabel = (temp: number): string => {
    if (temp < 4000) return t('vibe.lights.warm', 'Warm');
    if (temp > 5000) return t('vibe.lights.cool', 'Cool');
    return t('vibe.lights.neutral', 'Neutral');
  };

  const tempValue = createElement('span', { className: 'vibe-control__value' }, [
    getWarmthLabel(ctx.state.lights.colorTemp),
  ]);

  let colorTempTimeout: ReturnType<typeof setTimeout> | null = null;
  tempSlider.addEventListener('input', () => {
    ctx.state.lights.colorTemp = parseInt(tempSlider.value, 10);
    tempValue.textContent = getWarmthLabel(ctx.state.lights.colorTemp);
    if (colorTempTimeout) clearTimeout(colorTempTimeout);
    colorTempTimeout = setTimeout(() => {
      void ctx.onSetColorTemp(ctx.state.lights.colorTemp);
    }, DURATION.FAST);
  });

  tempControl.appendChild(tempSlider);
  tempControl.appendChild(tempValue);
  section.appendChild(tempControl);

  return section;
}
