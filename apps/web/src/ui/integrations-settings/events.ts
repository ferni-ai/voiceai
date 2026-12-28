/**
 * Event bindings for Integrations Settings UI.
 *
 * @module ui/integrations-settings/events
 */

import { t } from '../../i18n/index.js';
import type { IntegrationsUICallbacks } from './types.js';

export function bindIntegrationsEvents(
  panel: HTMLElement,
  callbacks: IntegrationsUICallbacks,
  onHide: () => void
): void {
  panel.querySelector('.integrations-settings__backdrop')?.addEventListener('click', onHide);
  panel.querySelector('.integrations-settings__close')?.addEventListener('click', onHide);

  panel.querySelectorAll('[data-action="connect-biometrics"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const platform = (btn as HTMLElement).dataset.platform || '';
      callbacks.onConnectBiometrics?.(platform);
    });
  });

  panel.querySelector('[data-action="disconnect-biometrics"]')?.addEventListener('click', () => {
    callbacks.onDisconnectBiometrics?.();
  });

  panel.querySelector('[data-action="connect-calendar"]')?.addEventListener('click', () => {
    callbacks.onConnectCalendar?.();
  });

  panel.querySelector('[data-action="disconnect-calendar"]')?.addEventListener('click', () => {
    callbacks.onDisconnectCalendar?.();
  });

  panel.querySelector('[data-action="connect-linkedin"]')?.addEventListener('click', () => {
    callbacks.onConnectLinkedIn?.();
  });

  panel.querySelector('[data-action="disconnect-linkedin"]')?.addEventListener('click', () => {
    callbacks.onDisconnectLinkedIn?.();
  });

  panel.querySelector('[data-action="connect-banking"]')?.addEventListener('click', () => {
    callbacks.onConnectBanking?.();
  });

  panel.querySelector('[data-action="disconnect-banking"]')?.addEventListener('click', () => {
    callbacks.onDisconnectBanking?.();
  });

  panel.querySelector('[data-action="view-social-graph"]')?.addEventListener('click', () => {
    callbacks.onViewSocialGraph?.();
  });

  panel.querySelector('[data-action="clear-social-graph"]')?.addEventListener('click', () => {
    if (
      confirm(
        t(
          'forms.confirmClearData',
          'Are you sure you want to clear all relationship data? This cannot be undone.'
        )
      )
    ) {
      callbacks.onClearSocialGraph?.();
    }
  });
}
