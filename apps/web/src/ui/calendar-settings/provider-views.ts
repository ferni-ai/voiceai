/**
 * Calendar Settings HTML View Builders
 *
 * Pure HTML renderers for loading, error, provider cards, and notification toggles.
 *
 * @module calendar-settings/provider-views
 */

import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import {
  escapeHtml,
  formatSyncDate,
  type CalendarProvidersStatus,
  type CalendarStatus,
} from './types.js';

function buildHeaderHtml(): string {
  return `
    <header class="calendar-settings__header">
      <div class="calendar-settings__icon">${ICONS.calendar}</div>
      <h2 class="calendar-settings__title">${t('calendarSettings.header')}</h2>
      <button class="calendar-settings__close" aria-label="${t('common.close')}">
        ${ICONS.close}
      </button>
    </header>
  `;
}

export function buildLoadingHtml(): string {
  return `
    ${buildHeaderHtml()}
    <div class="calendar-settings__loading">
      <div class="calendar-settings__spinner"></div>
      <p>${t('calendarSettings.loading')}</p>
    </div>
  `;
}

export function buildErrorHtml(message: string): string {
  return `
    ${buildHeaderHtml()}
    <div class="calendar-settings__error">
      <p>${escapeHtml(message)}</p>
      <button class="calendar-settings__btn calendar-settings__btn--secondary" data-action="retry">
        ${t('calendarSettings.tryAgain')}
      </button>
    </div>
  `;
}

function buildGoogleSection(status: CalendarStatus): string {
  if (status.connected) {
    return `
      <div class="calendar-settings__provider calendar-settings__provider--connected">
        <div class="calendar-settings__provider-header">
          <div class="calendar-settings__provider-icon">${ICONS.googleMark}</div>
          <div class="calendar-settings__provider-info">
            <span class="calendar-settings__provider-name">${t('calendarSettings.googleCalendar')}</span>
            <span class="calendar-settings__provider-status">
              ${status.email ? escapeHtml(status.email) : t('common.connected')}
            </span>
          </div>
          <div class="calendar-settings__provider-badge calendar-settings__provider-badge--synced">${t('calendarSettings.synced')}</div>
        </div>
        ${
          status.lastSynced
            ? `<div class="calendar-settings__provider-meta">${t('calendarSettings.lastSynced', { date: formatSyncDate(status.lastSynced) })}</div>`
            : ''
        }
        <div class="calendar-settings__provider-actions" role="button" tabindex="0">
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--secondary" data-action="sync">
            ${ICONS.refresh}
            <span>${t('calendarSettings.sync')}</span>
          </button>
          <button aria-label="${t('accessibility.settings')}" class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="select-google" title="${t('forms.chooseCalendars')}">
            ${ICONS.settings}
          </button>
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="disconnect">
            <span>${t('calendarSettings.disconnect')}</span>
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="calendar-settings__provider calendar-settings__provider--available">
      <div class="calendar-settings__provider-header">
        <div class="calendar-settings__provider-icon">${ICONS.googleMark}</div>
        <div class="calendar-settings__provider-info">
          <span class="calendar-settings__provider-name">${t('calendarSettings.googleCalendar')}</span>
          <span class="calendar-settings__provider-status">${t('calendarSettings.syncYourEvents')}</span>
        </div>
      </div>
      <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--primary" data-action="connect">
        ${ICONS.link}
        <span>${t('calendarSettings.connect')}</span>
      </button>
    </div>
  `;
}

function buildAppleSection(providersStatus: CalendarProvidersStatus | null): string {
  if (providersStatus?.apple?.connected) {
    return `
      <div class="calendar-settings__provider calendar-settings__provider--connected">
        <div class="calendar-settings__provider-header">
          <div class="calendar-settings__provider-icon calendar-settings__provider-icon--apple">${ICONS.appleMark}</div>
          <div class="calendar-settings__provider-info">
            <span class="calendar-settings__provider-name">${t('calendarSettings.appleCalendar')}</span>
            <span class="calendar-settings__provider-status">
              ${providersStatus.apple.email ? escapeHtml(providersStatus.apple.email) : t('common.connected')}
            </span>
          </div>
          <div class="calendar-settings__provider-badge calendar-settings__provider-badge--synced">${t('calendarSettings.synced')}</div>
        </div>
        <div class="calendar-settings__provider-actions" role="button" tabindex="0">
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--secondary" data-action="sync-apple">
            ${ICONS.refresh}
            <span>${t('calendarSettings.sync')}</span>
          </button>
          <button aria-label="${t('accessibility.settings')}" class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="select-apple" title="${t('forms.chooseCalendars')}">
            ${ICONS.settings}
          </button>
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="disconnect-apple">
            <span>${t('calendarSettings.disconnect')}</span>
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="calendar-settings__provider calendar-settings__provider--available">
      <div class="calendar-settings__provider-header">
        <div class="calendar-settings__provider-icon calendar-settings__provider-icon--apple">${ICONS.appleMark}</div>
        <div class="calendar-settings__provider-info">
          <span class="calendar-settings__provider-name">${t('calendarSettings.appleCalendar')}</span>
          <span class="calendar-settings__provider-status">${t('calendarSettings.appleStatus')}</span>
        </div>
      </div>
      <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--primary" data-action="connect-apple">
        ${ICONS.link}
        <span>${t('calendarSettings.connect')}</span>
      </button>
    </div>
  `;
}

function buildOutlookSection(providersStatus: CalendarProvidersStatus | null): string {
  if (providersStatus?.outlook?.connected) {
    return `
      <div class="calendar-settings__provider calendar-settings__provider--connected">
        <div class="calendar-settings__provider-header">
          <div class="calendar-settings__provider-icon">${ICONS.outlookMark}</div>
          <div class="calendar-settings__provider-info">
            <span class="calendar-settings__provider-name">${t('calendarSettings.outlook')}</span>
            <span class="calendar-settings__provider-status">
              ${providersStatus.outlook.email ? escapeHtml(providersStatus.outlook.email) : t('common.connected')}
            </span>
          </div>
          <div class="calendar-settings__provider-badge calendar-settings__provider-badge--synced">${t('calendarSettings.synced')}</div>
        </div>
        <div class="calendar-settings__provider-actions" role="button" tabindex="0">
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--secondary" data-action="sync-outlook">
            ${ICONS.refresh}
            <span>${t('calendarSettings.sync')}</span>
          </button>
          <button aria-label="${t('accessibility.settings')}" class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="select-outlook" title="${t('forms.chooseCalendars')}">
            ${ICONS.settings}
          </button>
          <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost" data-action="disconnect-outlook">
            <span>${t('calendarSettings.disconnect')}</span>
          </button>
        </div>
      </div>
    `;
  }

  if (providersStatus?.outlook?.configured) {
    return `
      <div class="calendar-settings__provider calendar-settings__provider--available">
        <div class="calendar-settings__provider-header">
          <div class="calendar-settings__provider-icon">${ICONS.outlookMark}</div>
          <div class="calendar-settings__provider-info">
            <span class="calendar-settings__provider-name">${t('calendarSettings.outlook')}</span>
            <span class="calendar-settings__provider-status">${t('calendarSettings.outlookStatus')}</span>
          </div>
        </div>
        <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--primary" data-action="connect-outlook">
          ${ICONS.link}
          <span>${t('calendarSettings.connect')}</span>
        </button>
      </div>
    `;
  }

  return '';
}

function buildNotificationsAndConflictsHtml(): string {
  return `
    <div class="calendar-settings__notifications-section">
      <h3 class="calendar-settings__section-title">${t('calendarSettings.notificationsSection')}</h3>
      <div class="calendar-settings__notification-toggles">
        <label class="calendar-settings__toggle">
          <input type="checkbox" data-setting="preMeetingReminder" checked>
          <span class="calendar-settings__toggle-label">
            <span class="calendar-settings__toggle-title">${t('calendarSettings.meetingReminders')}</span>
            <span class="calendar-settings__toggle-desc">${t('calendarSettings.meetingRemindersDesc')}</span>
          </span>
        </label>
        <label class="calendar-settings__toggle">
          <input type="checkbox" data-setting="meetingBriefing" checked>
          <span class="calendar-settings__toggle-label">
            <span class="calendar-settings__toggle-title">${t('calendarSettings.meetingBriefings')}</span>
            <span class="calendar-settings__toggle-desc">${t('calendarSettings.meetingBriefingsDesc')}</span>
          </span>
        </label>
        <label class="calendar-settings__toggle">
          <input type="checkbox" data-setting="postMeetingFollowup">
          <span class="calendar-settings__toggle-label">
            <span class="calendar-settings__toggle-title">${t('calendarSettings.postMeetingFollowup')}</span>
            <span class="calendar-settings__toggle-desc">${t('calendarSettings.postMeetingFollowupDesc')}</span>
          </span>
        </label>
        <label class="calendar-settings__toggle">
          <input type="checkbox" data-setting="weeklyDigest" checked>
          <span class="calendar-settings__toggle-label">
            <span class="calendar-settings__toggle-title">${t('calendarSettings.weeklyDigest')}</span>
            <span class="calendar-settings__toggle-desc">${t('calendarSettings.weeklyDigestDesc')}</span>
          </span>
        </label>
      </div>
    </div>
    <div class="calendar-settings__conflicts-section">
      <button class="calendar-settings__btn calendar-settings__btn--small calendar-settings__btn--ghost calendar-settings__btn--full" data-action="show-conflicts">
        ${ICONS.alert}
        <span>${t('calendarSettings.viewSyncConflicts')}</span>
      </button>
    </div>
  `;
}

export function buildContentHtml(
  status: CalendarStatus,
  providersStatus: CalendarProvidersStatus | null,
  hasAnyConnected: boolean
): string {
  return `
    ${buildHeaderHtml()}
    <div class="calendar-settings__content">
      <div class="calendar-settings__native">
        <div class="calendar-settings__native-header">
          <div class="calendar-settings__status-icon calendar-settings__status-icon--success">${ICONS.check}</div>
          <div class="calendar-settings__status-text">
            <span class="calendar-settings__status-label">${t('calendarSettings.ferniCalendar')}</span>
            <span class="calendar-settings__status-detail">${t('calendarSettings.ferniCalendarDesc')}</span>
          </div>
        </div>
        <p class="calendar-settings__native-description">${t('calendarSettings.nativeDescription')}</p>
      </div>

      <div class="calendar-settings__divider">
        <span>${t('calendarSettings.syncIntegrations')}</span>
      </div>

      <div class="calendar-settings__providers">
        ${buildGoogleSection(status)}
        ${buildAppleSection(providersStatus)}
        ${buildOutlookSection(providersStatus)}
      </div>

      ${hasAnyConnected ? buildNotificationsAndConflictsHtml() : ''}

      <p class="calendar-settings__privacy">
        ${t('calendarSettings.integrationsPrivacy')}
      </p>
    </div>
  `;
}
