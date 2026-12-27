/**
 * Calendar Settings API & Provider Operations
 *
 * Fetches provider connection status, saves notification preferences, and
 * handles OAuth/sync/disconnect calls.
 *
 * @module calendar-settings/provider-actions
 */

import { t } from '../../i18n/index.js';
import { apiGet, apiPost } from '../../utils/api.js';
import { toast } from '../whisper.ui.js';
import {
  getCalendarAccountId,
  type CalendarProvidersStatus,
  type CalendarStatus,
} from './types.js';

function fallbackProvidersStatus(
  status: CalendarStatus,
  outlookConfigured = false
): CalendarProvidersStatus {
  return {
    google: {
      provider: 'google',
      connected: status.connected,
      email: status.email,
      lastSynced: status.lastSynced,
      configured: true,
    },
    apple: {
      provider: 'apple',
      connected: false,
      configured: true,
    },
    outlook: {
      provider: 'outlook',
      connected: false,
      configured: outlookConfigured,
    },
  };
}

/** Load calendar status and per-provider status from the API. */
export async function fetchCalendarStatuses(): Promise<{
  status: CalendarStatus;
  providersStatus: CalendarProvidersStatus;
}> {
  try {
    const response = await apiGet<{ connected?: boolean; lastSynced?: string }>(
      '/api/calendar/status'
    );

    const status: CalendarStatus =
      response.ok && response.data?.connected === true
        ? { connected: true, lastSynced: response.data.lastSynced }
        : { connected: false };

    try {
      const providersResponse = await apiGet<{
        success: boolean;
        providers: CalendarProvidersStatus;
      }>('/api/calendar/providers/status');

      if (providersResponse.data?.success) {
        return { status, providersStatus: providersResponse.data.providers };
      }

      const outlookConfigured = Boolean(
        (providersResponse.data as Record<string, unknown> | undefined)?.outlookConfigured
      );
      return { status, providersStatus: fallbackProvidersStatus(status, outlookConfigured) };
    } catch {
      return { status, providersStatus: fallbackProvidersStatus(status, false) };
    }
  } catch {
    const status: CalendarStatus = { connected: false };
    return { status, providersStatus: fallbackProvidersStatus(status, false) };
  }
}

export async function loadNotificationPreferences(wrapper: HTMLElement | null): Promise<void> {
  try {
    const userId = getCalendarAccountId();
    const res = await apiGet<{ preferences: Record<string, boolean> }>(
      `/api/calendar/notification-preferences?userId=${encodeURIComponent(userId)}`
    );

    if (res.ok && res.data?.preferences) {
      Object.entries(res.data.preferences).forEach(([key, value]) => {
        const checkbox = wrapper?.querySelector(
          `input[data-setting="${key}"]`
        ) as HTMLInputElement | null;
        if (checkbox) checkbox.checked = value;
      });
    }
  } catch {
    // Silently fail - defaults are fine
  }
}

export async function saveNotificationPreference(
  setting: string,
  enabled: boolean
): Promise<boolean> {
  try {
    const res = await apiPost('/api/calendar/notification-preferences', {
      userId: getCalendarAccountId(),
      setting,
      enabled,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function postProviderAction(
  provider: 'google' | 'apple' | 'outlook',
  action: 'disconnect' | 'sync'
): Promise<void> {
  const res = await apiPost(`/calendar/${provider}/${action}`, { user_id: getCalendarAccountId() });
  if (!res.ok) throw new Error(res.error || `Failed to ${action} ${provider} calendar`);
}

export interface CalendarActionHandlers {
  onConnectGoogle: () => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onSyncGoogle: () => Promise<void>;
  onConnectApple: () => void;
  onDisconnectApple: () => Promise<void>;
  onSyncApple: () => Promise<void>;
  onConnectOutlook: () => Promise<void>;
  onDisconnectOutlook: () => Promise<void>;
  onSyncOutlook: () => Promise<void>;
  onSelectCalendar: (provider: 'google' | 'apple' | 'outlook') => void;
  onShowConflicts: () => void;
}

export function bindCalendarActionListeners(
  wrapper: HTMLElement | null,
  handlers: CalendarActionHandlers
): void {
  const on = (selector: string, fn: () => void | Promise<void>) => {
    wrapper?.querySelector(selector)?.addEventListener('click', () => {
      void fn();
    });
  };

  on('[data-action="connect"]', handlers.onConnectGoogle);
  on('[data-action="disconnect"]', handlers.onDisconnectGoogle);
  on('[data-action="sync"]', handlers.onSyncGoogle);

  on('[data-action="connect-apple"]', handlers.onConnectApple);
  on('[data-action="disconnect-apple"]', handlers.onDisconnectApple);
  on('[data-action="sync-apple"]', handlers.onSyncApple);

  on('[data-action="connect-outlook"]', handlers.onConnectOutlook);
  on('[data-action="disconnect-outlook"]', handlers.onDisconnectOutlook);
  on('[data-action="sync-outlook"]', handlers.onSyncOutlook);

  on('[data-action="select-google"]', () => handlers.onSelectCalendar('google'));
  on('[data-action="select-apple"]', () => handlers.onSelectCalendar('apple'));
  on('[data-action="select-outlook"]', () => handlers.onSelectCalendar('outlook'));
  on('[data-action="show-conflicts"]', handlers.onShowConflicts);

  wrapper
    ?.querySelectorAll('.calendar-settings__toggle input[type="checkbox"]')
    .forEach((input) => {
      input.addEventListener('change', (e) => {
        const checkbox = e.target as HTMLInputElement;
        const setting = checkbox.dataset.setting;
        if (!setting) return;
        const desired = checkbox.checked;
        void saveNotificationPreference(setting, desired).then((saved) => {
          if (!saved) {
            checkbox.checked = !desired;
            toast.error(t('toasts.couldNotSave'));
          }
        });
      });
    });

  void loadNotificationPreferences(wrapper);
}

export function createCalendarPanelDom(
  ariaLabel: string,
  onBackdropClick: () => void
): { panel: HTMLElement; wrapper: HTMLElement } {
  const panel = document.createElement('div');
  panel.className = 'calendar-settings';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', ariaLabel);

  const wrapper = document.createElement('div');
  wrapper.className = 'calendar-settings__wrapper';
  panel.appendChild(wrapper);

  panel.addEventListener('click', (e) => {
    if (e.target === panel) onBackdropClick();
  });

  document.body.appendChild(panel);
  return { panel, wrapper };
}

export function hasAnyConnectedProvider(
  status: CalendarStatus | null,
  providersStatus: CalendarProvidersStatus | null
): boolean {
  return !!(
    status?.connected ||
    providersStatus?.google?.connected ||
    providersStatus?.apple?.connected ||
    providersStatus?.outlook?.connected
  );
}

export function setSyncButtonBusy(
  wrapper: HTMLElement | null,
  buttonSelector: string,
  refreshIcon: string,
  syncingLabel: string
): void {
  const syncButton = wrapper?.querySelector<HTMLButtonElement>(buttonSelector);
  if (syncButton) {
    syncButton.disabled = true;
    syncButton.innerHTML = `${refreshIcon}<span>${syncingLabel}</span>`;
  }
}
