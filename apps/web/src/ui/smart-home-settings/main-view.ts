/**
 * Smart Home Settings Shell, Loading & Integration Cards View
 *
 * @module smart-home-settings/main-view
 */

import { formatNumber, t } from '../../i18n/index.js';
import { clearElement, createElement, createIcon } from './dom.js';
import type { IconName, IntegrationStatus, MainViewActions, SetupFlowId } from './types.js';

export function createSettingsShell(onClose: () => void): HTMLElement {
  const container = createElement('div', { className: 'smart-home-settings' });
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-label', t('smarthome.settingsTitle'));

  const backdrop = createElement('div', { className: 'smart-home-settings__backdrop' });
  backdrop.addEventListener('click', onClose);
  container.appendChild(backdrop);

  const panel = createElement('div', { className: 'smart-home-settings__panel' });
  const header = createElement('div', { className: 'smart-home-settings__header' });

  const titleDiv = createElement('div', { className: 'smart-home-settings__title' });
  const titleIconDiv = createElement('div', { className: 'smart-home-settings__title-icon' });
  const homeIcon = createIcon('home');
  if (homeIcon) titleIconDiv.appendChild(homeIcon);
  titleDiv.appendChild(titleIconDiv);
  titleDiv.appendChild(createElement('h2', { textContent: 'Your Home' }));
  header.appendChild(titleDiv);

  const closeBtn = createElement('button', {
    className: 'smart-home-settings__close',
    attributes: { 'aria-label': t('common.close') },
  });
  const closeIcon = createIcon('close');
  if (closeIcon) closeBtn.appendChild(closeIcon);
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);

  panel.appendChild(header);
  panel.appendChild(createElement('div', { className: 'smart-home-settings__content' }));
  container.appendChild(panel);
  return container;
}

export function renderLoadingState(container: HTMLElement | null): void {
  const content = container?.querySelector('.smart-home-settings__content');
  if (!content) return;

  clearElement(content);

  const loading = createElement('div', { className: 'smart-home-settings__loading' });
  loading.appendChild(createElement('div', { className: 'smart-home-settings__spinner' }));
  loading.appendChild(createElement('p', { textContent: t('smarthome.checkingDevices') }));
  content.appendChild(loading);
}

function createIntegrationCard(
  options: {
    id: string;
    name: string;
    description: string;
    icon: IconName;
    connected: boolean;
    details?: Array<{ label: string; value: string }>;
  },
  actions: MainViewActions
): HTMLElement {
  const card = createElement('div', {
    className: `smart-home-settings__card${options.connected ? ' smart-home-settings__card--connected' : ''}`,
  });
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');

  const header = createElement('div', { className: 'smart-home-settings__card-header' });
  const info = createElement('div', { className: 'smart-home-settings__card-info' });

  const iconDiv = createElement('div', { className: 'smart-home-settings__card-icon' });
  const icon = createIcon(options.icon);
  if (icon) iconDiv.appendChild(icon);
  info.appendChild(iconDiv);

  const text = createElement('div', { className: 'smart-home-settings__card-text' });
  text.appendChild(createElement('h3', { textContent: options.name }));
  text.appendChild(createElement('p', { textContent: options.description }));
  info.appendChild(text);

  header.appendChild(info);

  const status = createElement('div', {
    className: `smart-home-settings__card-status smart-home-settings__card-status--${options.connected ? 'connected' : 'disconnected'}`,
  });
  const statusIcon = createIcon(options.connected ? 'check' : 'chevronRight');
  if (statusIcon) status.appendChild(statusIcon);
  status.appendChild(
    createElement('span', {
      textContent: t(options.connected ? 'common.connected' : 'smarthome.setUp'),
    })
  );
  header.appendChild(status);
  card.appendChild(header);

  if (options.details && options.details.length > 0) {
    const details = createElement('div', { className: 'smart-home-settings__card-details' });
    for (const detail of options.details) {
      const detailEl = createElement('div', { className: 'smart-home-settings__detail' });
      detailEl.appendChild(
        createElement('span', {
          className: 'smart-home-settings__detail-label',
          textContent: t('smarthome.detailLabel', { label: detail.label }),
        })
      );
      detailEl.appendChild(
        createElement('span', {
          className: 'smart-home-settings__detail-value',
          textContent: detail.value,
        })
      );
      details.appendChild(detailEl);
    }
    card.appendChild(details);
  }

  const handleCardActivate = () => {
    if (options.id === 'siri') {
      actions.onOpenSiriShortcuts();
      return;
    }
    if (options.connected) {
      actions.onDisconnect(options.id, options.name);
    } else {
      actions.onStartSetup(options.id as SetupFlowId);
    }
  };
  card.addEventListener('click', handleCardActivate);
  card.addEventListener('keydown', (e: Event) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      handleCardActivate();
    }
  });

  return card;
}

export function renderMainView(
  container: HTMLElement | null,
  status: IntegrationStatus,
  actions: MainViewActions
): void {
  const content = container?.querySelector('.smart-home-settings__content');
  if (!content) return;

  clearElement(content);

  const welcome = createElement('div', { className: 'smart-home-settings__welcome' });
  welcome.appendChild(
    createElement('p', {
      className: 'smart-home-settings__welcome-text',
      textContent: t('smarthome.welcome'),
    })
  );
  content.appendChild(welcome);

  const integrations = createElement('div', { className: 'smart-home-settings__integrations' });

  integrations.appendChild(
    createIntegrationCard(
      {
        id: 'ecobee',
        name: t('smarthome.ecobee'),
        description: t('smarthome.ecobeeDescription'),
        icon: 'thermometer',
        connected: status.ecobee.connected,
        details: status.ecobee.connected
          ? [
              {
                label: t('smarthome.name'),
                value: status.ecobee.thermostatName || t('smarthome.defaultThermostat'),
              },
              {
                label: t('smarthome.current'),
                value: status.ecobee.currentTemp
                  ? formatNumber(status.ecobee.currentTemp, { style: 'unit', unit: 'fahrenheit' })
                  : '--',
              },
              {
                label: t('smarthome.mode'),
                value: t(
                  `smarthome.modes.${status.ecobee.mode || 'auto'}`,
                  status.ecobee.mode || 'auto'
                ),
              },
            ]
          : undefined,
      },
      actions
    )
  );

  integrations.appendChild(
    createIntegrationCard(
      {
        id: 'hue',
        name: t('smarthome.philipsHue'),
        description: t('smarthome.hueDescription'),
        icon: 'lightbulb',
        connected: status.hue.connected,
        details: status.hue.connected
          ? [
              { label: t('smarthome.bridge'), value: status.hue.bridgeIp || t('common.connected') },
              { label: t('smarthome.lights'), value: `${status.hue.lightCount || 0}` },
            ]
          : undefined,
      },
      actions
    )
  );

  integrations.appendChild(
    createIntegrationCard(
      {
        id: 'lifx',
        name: t('smarthome.lifx'),
        description: t('smarthome.lifxDescription'),
        icon: 'sun',
        connected: status.lifx.connected,
        details: status.lifx.connected
          ? [{ label: t('smarthome.lights'), value: `${status.lifx.lightCount || 0}` }]
          : undefined,
      },
      actions
    )
  );

  integrations.appendChild(
    createIntegrationCard(
      {
        id: 'sonos',
        name: t('smarthome.sonos'),
        description: t('smarthome.sonosDescription'),
        icon: 'speaker',
        connected: status.sonos.connected,
        details: status.sonos.connected
          ? [
              { label: t('smarthome.speakers'), value: `${status.sonos.speakerCount || 0}` },
              {
                label: t('smarthome.nowPlaying'),
                value: status.sonos.primaryGroup || t('smarthome.idle'),
              },
            ]
          : undefined,
      },
      actions
    )
  );

  integrations.appendChild(
    createIntegrationCard(
      {
        id: 'siri',
        name: t('smarthome.siriShortcuts', 'Siri Shortcuts'),
        description: t('smarthome.siriShortcutsDescription', 'Tokens for Shortcuts on your phone'),
        icon: 'apple',
        connected: false,
      },
      actions
    )
  );

  content.appendChild(integrations);
}
