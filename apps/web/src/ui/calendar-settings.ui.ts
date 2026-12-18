/**
 * Calendar Settings UI
 *
 * Thin facade orchestrating calendar provider sync settings and delegating
 * views, Apple setup, provider operations, and design-token styles to
 * ./calendar-settings/.
 *
 * @module calendar-settings.ui
 */

import { t } from '../i18n/index.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { showCalendarConflicts } from './calendar-conflicts.ui.js';
import { showCalendarSelection } from './calendar-selection.ui.js';
import { renderAppleSetupModal } from './calendar-settings/apple-setup.js';
import { ICONS } from './calendar-settings/icons.js';
import {
  bindCalendarActionListeners,
  fetchCalendarStatuses,
  postProviderAction,
} from './calendar-settings/provider-actions.js';
import {
  buildContentHtml,
  buildErrorHtml,
  buildLoadingHtml,
} from './calendar-settings/provider-views.js';
import { getCalendarBaseStyles } from './calendar-settings/styles-base.js';
import { getCalendarFormStyles } from './calendar-settings/styles-forms.js';
import { getCalendarProviderStyles } from './calendar-settings/styles-providers.js';
import type {
  CalendarProvidersStatus,
  CalendarSettingsCallbacks,
  CalendarStatus,
  ProviderStatus,
} from './calendar-settings/types.js';

export type {
  CalendarProvidersStatus,
  CalendarSettingsCallbacks,
  CalendarStatus,
  ProviderStatus,
};

class CalendarSettingsUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: CalendarSettingsCallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private status: CalendarStatus | null = null;
  private providersStatus: CalendarProvidersStatus | null = null;
  private isLoading = false;

  initialize(): void {
    if (this.panel) return;
    document.querySelectorAll('.calendar-settings').forEach((el) => el.remove());
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: CalendarSettingsCallbacks): void {
    this.callbacks = callbacks;
  }

  async show(): Promise<void> {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.renderLoading();
    this.panel.classList.add('calendar-settings--visible');
    this.isVisible = true;
    await this.loadStatus();
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('calendar-settings--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      void this.show();
    }
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'calendar-settings';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('calendarSettings.title'));

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'calendar-settings__wrapper';
    this.panel.appendChild(this.wrapper);

    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.hide();
    });

    document.body.appendChild(this.panel);
  }

  private async loadStatus(): Promise<void> {
    const { status, providersStatus } = await fetchCalendarStatuses();
    this.status = status;
    this.providersStatus = providersStatus;
    this.renderContent();
  }

  private renderLoading(): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildLoadingHtml();
    this.bindCloseButton();
  }

  private renderContent(): void {
    if (!this.wrapper || !this.status) return;
    this.wrapper.innerHTML = buildContentHtml(
      this.status,
      this.providersStatus,
      this.hasAnyProviderConnected()
    );
    this.bindCloseButton();
    bindCalendarActionListeners(this.wrapper, {
      onConnectGoogle: () => this.connectGoogle(),
      onDisconnectGoogle: () => this.disconnectGoogle(),
      onSyncGoogle: () => this.syncGoogle(),
      onConnectApple: () => this.showAppleSetup(),
      onDisconnectApple: () => this.disconnectApple(),
      onSyncApple: () => this.syncApple(),
      onConnectOutlook: () => this.connectOutlook(),
      onDisconnectOutlook: () => this.disconnectOutlook(),
      onSyncOutlook: () => this.syncOutlook(),
      onSelectCalendar: (provider) => showCalendarSelection(provider, () => void this.loadStatus()),
      onShowConflicts: () => showCalendarConflicts(),
    });
  }

  private renderError(message: string): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildErrorHtml(message);
    this.bindCloseButton();
    this.wrapper.querySelector('[data-action="retry"]')?.addEventListener('click', () => {
      this.renderLoading();
      void this.loadStatus();
    });
  }

  private bindCloseButton(): void {
    this.wrapper?.querySelector('.calendar-settings__close')?.addEventListener('click', () => {
      this.hide();
    });
  }

  private async connectOAuth(provider: 'google_calendar' | 'microsoft_calendar'): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    try {
      const result = await startOAuthConnect(provider);
      if (!result.success) this.renderError(result.error ?? t('calendar.providers.connectError'));
    } finally {
      this.isLoading = false;
    }
  }

  private async connectGoogle(): Promise<void> {
    await this.connectOAuth('google_calendar');
  }

  private async connectOutlook(): Promise<void> {
    await this.connectOAuth('microsoft_calendar');
  }

  private async disconnectProvider(provider: 'google' | 'apple' | 'outlook'): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    try {
      await postProviderAction(provider, 'disconnect');
      if (provider === 'google') this.status = { connected: false };
      if (this.providersStatus) {
        this.providersStatus[provider] = { ...this.providersStatus[provider], connected: false };
      }
      this.renderContent();
      if (provider === 'google') this.callbacks.onConnectionChange?.(false);
    } catch {
      this.renderError(t('calendar.providers.disconnectError'));
    } finally {
      this.isLoading = false;
    }
  }

  private disconnectGoogle(): Promise<void> {
    return this.disconnectProvider('google');
  }

  private disconnectApple(): Promise<void> {
    return this.disconnectProvider('apple');
  }

  private disconnectOutlook(): Promise<void> {
    return this.disconnectProvider('outlook');
  }

  private async syncProvider(
    provider: 'google' | 'apple' | 'outlook',
    buttonSelector: string
  ): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;

    const syncButton = this.wrapper?.querySelector(buttonSelector) as HTMLButtonElement | null;
    if (syncButton) {
      syncButton.disabled = true;
      syncButton.innerHTML = `${ICONS.refresh}<span>${t('calendarSettings.syncing')}</span>`;
    }

    try {
      await postProviderAction(provider, 'sync');
      await this.loadStatus();
    } catch {
      this.renderError(t('calendar.providers.syncError'));
    } finally {
      this.isLoading = false;
    }
  }

  private syncGoogle(): Promise<void> {
    return this.syncProvider('google', '[data-action="sync"]');
  }

  private syncApple(): Promise<void> {
    return this.syncProvider('apple', '[data-action="sync-apple"]');
  }

  private syncOutlook(): Promise<void> {
    return this.syncProvider('outlook', '[data-action="sync-outlook"]');
  }

  private showAppleSetup(): void {
    if (!this.wrapper) return;
    renderAppleSetupModal(this.wrapper, {
      onBack: () => this.renderContent(),
      onClose: () => this.hide(),
      onConnected: () => this.loadStatus(),
    });
  }

  private hasAnyProviderConnected(): boolean {
    return !!(
      this.status?.connected ||
      this.providersStatus?.google?.connected ||
      this.providersStatus?.apple?.connected ||
      this.providersStatus?.outlook?.connected
    );
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent = `${getCalendarBaseStyles()}${getCalendarProviderStyles()}${getCalendarFormStyles()}`;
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

let instance: CalendarSettingsUI | null = null;

export function getCalendarSettingsUI(): CalendarSettingsUI {
  if (!instance) instance = new CalendarSettingsUI();
  return instance;
}

export function showCalendarSettings(): void {
  void getCalendarSettingsUI().show();
}

export const openCalendarSettings = showCalendarSettings;

export function hideCalendarSettings(): void {
  getCalendarSettingsUI().hide();
}

export default CalendarSettingsUI;
