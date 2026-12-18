/**
 * Calendar Settings Types & Formatting Helpers
 *
 * @module calendar-settings/types
 */

import { formatDate } from '../../i18n/index.js';

export interface CalendarStatus {
  connected: boolean;
  email?: string;
  calendarName?: string;
  lastSynced?: string;
  scopes?: string[];
}

export interface ProviderStatus {
  provider: 'google' | 'apple' | 'outlook';
  connected: boolean;
  email?: string;
  lastSynced?: string;
  configured: boolean;
}

export interface CalendarProvidersStatus {
  google: ProviderStatus;
  apple: ProviderStatus;
  outlook: ProviderStatus;
}

export interface CalendarSettingsCallbacks {
  onClose?: () => void;
  onConnectionChange?: (connected: boolean) => void;
}

export function getCalendarAccountId(): string {
  return localStorage.getItem('ferni_user_id') || 'anonymous';
}

export function formatSyncDate(dateString: string): string {
  try {
    return formatDate(new Date(dateString), {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return dateString;
  }
}

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
