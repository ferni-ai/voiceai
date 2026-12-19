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

export interface ProviderMarkPalette {
  googleBlue: string;
  googleGreen: string;
  googleYellow: string;
  googleRed: string;
  apple: string;
  outlook: string;
}

export interface CalendarCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  c10: string;
  c11: string;
  c12: string;
  c13: string;
  c14: string;
  c15: string;
  c16: string;
  c17: string;
  c18: string;
  c19: string;
  c20: string;
  c21: string;
  c22: string;
  c23: string;
  c24: string;
  c25: string;
  c26: string;
  c27: string;
  c28: string;
  c29: string;
  c30: string;
  c31: string;
  c32: string;
  d1: string;
  d2: string;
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
