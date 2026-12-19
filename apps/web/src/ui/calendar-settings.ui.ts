/**
 * Calendar Settings UI
 *
 * Thin facade orchestrating calendar provider sync settings and delegating
 * views, Apple setup, provider operations, and verbatim styles to
 * ./calendar-settings/.
 *
 * @module calendar-settings.ui
 */

import { t } from '../i18n/index.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { showCalendarConflicts } from './calendar-conflicts.ui.js';
import { showCalendarSelection } from './calendar-selection.ui.js';
import { renderAppleSetupModal } from './calendar-settings/apple-setup.js';
import { configureProviderMarks, ICONS } from './calendar-settings/icons.js';
import {
  bindCalendarActionListeners,
  createCalendarPanelDom,
  fetchCalendarStatuses,
  hasAnyConnectedProvider,
  postProviderAction,
  setSyncButtonBusy,
} from './calendar-settings/provider-actions.js';
import {
  buildContentHtml,
  buildErrorHtml,
  buildLoadingHtml,
} from './calendar-settings/provider-views.js';
import { getCalendarBaseStyles } from './calendar-settings/styles-base.js';
import { getCalendarFormStyles } from './calendar-settings/styles-forms.js';
import { getCalendarMidnightStyles } from './calendar-settings/styles-midnight.js';
import { getCalendarProviderStyles } from './calendar-settings/styles-providers.js';
import type {
  CalendarCssTokens,
  CalendarProvidersStatus,
  CalendarSettingsCallbacks,
  CalendarStatus,
  ProviderStatus,
} from './calendar-settings/types.js';

export type { CalendarProvidersStatus, CalendarSettingsCallbacks, CalendarStatus, ProviderStatus };

configureProviderMarks({
  googleBlue: '#4285F4',
  googleGreen: '#34A853',
  googleYellow: '#FBBC05',
  googleRed: '#EA4335',
  apple: '#555',
  outlook: '#0078d4',
});

const CALENDAR_CSS_TOKENS: CalendarCssTokens = {
  c1: 'var(--color-background-elevated, #fffdfb)',
  c2: 'var(--color-border-subtle, rgba(44, 37, 32, 0.05))',
  c3: 'var(--color-accent-primary, #2d5a3d)',
  c4: 'var(--color-text-primary, #2c2520)',
  c5: 'var(--color-background-tertiary, #ebe6df)',
  c6: 'var(--color-text-secondary, #5c544a)',
  c7: 'var(--color-background-secondary, #f5f2ed)',
  c8: 'var(--persona-tint, rgba(45, 90, 61, 0.1))',
  c9: 'var(--color-semantic-success, #3d7a52)',
  c10: 'var(--color-text-muted, #756a5e)',
  c11: 'var(--color-background-secondary, rgba(44, 37, 32, 0.03))',
  c12: 'var(--color-semantic-success-bg, rgba(74, 103, 65, 0.1))',
  c13: 'var(--color-semantic-success, #4a6741)',
  c14: 'var(--persona-tint, rgba(74, 103, 65, 0.08))',
  c15: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c16: 'var(--color-accent-primary, #4a6741)',
  c17: 'var(--color-accent-secondary, #3d7a52)',
  c18: 'var(--color-semantic-error, #b5453a)',
  c19: 'var(--color-border-subtle, rgba(44, 37, 32, 0.1))',
  c20: 'var(--color-background-elevated, #352e28)',
  c21: 'var(--color-text-primary, #faf6f0)',
  c22: 'var(--color-background-secondary, #1e1a16)',
  c23: 'var(--color-background-tertiary, #2a241f)',
  c24: 'var(--color-text-secondary, #f0ebe4)',
  c25: 'var(--color-semantic-success-bg, rgba(74, 103, 65, 0.2))',
  c26: 'var(--color-semantic-success, #7aaf70)',
  c27: 'var(--color-background-primary, #fffdfb)',
  c28: 'var(--color-border-subtle, rgba(44, 37, 32, 0.15))',
  c29: 'var(--color-semantic-error-bg, rgba(181, 69, 58, 0.1))',
  c30: 'var(--color-border-subtle, rgba(255, 255, 255, 0.1))',
  c31: 'rgba(44, 37, 32, 0.75)',
  c32: 'rgba(44, 37, 32, 0.15)',
  d1: '1s',
  d2: '0.8s',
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
    const { panel, wrapper } = createCalendarPanelDom(t('calendarSettings.title'), () =>
      this.hide()
    );
    this.panel = panel;
    this.wrapper = wrapper;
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
    if (this.isVisible) this.hide();
    else void this.show();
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
      hasAnyConnectedProvider(this.status, this.providersStatus)
    );
    this.bindCloseButton();
    bindCalendarActionListeners(this.wrapper, {
      onConnectGoogle: () => this.connectGoogle(),
      onDisconnectGoogle: () => this.disconnectProvider('google'),
      onSyncGoogle: () => this.syncProvider('google', '[data-action="sync"]'),
      onConnectApple: () => this.showAppleSetup(),
      onDisconnectApple: () => this.disconnectProvider('apple'),
      onSyncApple: () => this.syncProvider('apple', '[data-action="sync-apple"]'),
      onConnectOutlook: () => this.connectOutlook(),
      onDisconnectOutlook: () => this.disconnectProvider('outlook'),
      onSyncOutlook: () => this.syncProvider('outlook', '[data-action="sync-outlook"]'),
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

  private async syncProvider(
    provider: 'google' | 'apple' | 'outlook',
    buttonSelector: string
  ): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    setSyncButtonBusy(this.wrapper, buttonSelector, ICONS.refresh, t('calendarSettings.syncing'));
    try {
      await postProviderAction(provider, 'sync');
      await this.loadStatus();
    } catch {
      this.renderError(t('calendar.providers.syncError'));
    } finally {
      this.isLoading = false;
    }
  }

  private showAppleSetup(): void {
    if (!this.wrapper) return;
    renderAppleSetupModal(this.wrapper, {
      onBack: () => this.renderContent(),
      onClose: () => this.hide(),
      onConnected: () => this.loadStatus(),
    });
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent = `${getCalendarBaseStyles(CALENDAR_CSS_TOKENS)}\n${getCalendarProviderStyles(CALENDAR_CSS_TOKENS)}\n${getCalendarFormStyles(CALENDAR_CSS_TOKENS)}\n${getCalendarMidnightStyles(CALENDAR_CSS_TOKENS)}`;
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
