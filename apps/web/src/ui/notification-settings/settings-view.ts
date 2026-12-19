/**
 * Notification Settings View Templates
 *
 * Shell layout and Settings tab HTML builders for the notification settings panel.
 *
 * @module notification-settings/settings-view
 */

import { isNoStreaksOn } from '../../config/no-streaks.js';
import { t } from '../../i18n/index.js';
import type { OutreachPreferences } from '../../services/outreach.service.js';
import type { NotificationPreferences } from '../../services/push-notifications.service.js';
import { escapeHtml } from '../../utils/escape-html.js';
import { emailSwitchHtml, type EmailSwitch } from '../email-checkins-switch.js';
import { ICONS } from './icons.js';
import type { NotificationSettingsTab } from './types.js';

export function renderNotificationShellHtml(
  currentTab: NotificationSettingsTab,
  tabContentHtml: string
): string {
  return `
      <div class="notif-settings__card">
        <header class="notif-settings__header">
          <h2>${t('notificationSettings.title')}</h2>
          <button class="notif-settings__close" aria-label="${t('common.close')}">
            ${ICONS.close}
          </button>
        </header>

        <div class="notif-settings__tabs">
          <button class="notif-settings__tab ${currentTab === 'settings' ? 'notif-settings__tab--active' : ''}" data-tab="settings">
            ${ICONS.bell}
            ${t('accessibility.settings')}
          </button>
          <button class="notif-settings__tab ${currentTab === 'upcoming' ? 'notif-settings__tab--active' : ''}" data-tab="upcoming">
            ${ICONS.calendar}
            ${t('accessibility.upcoming')}
          </button>
        </div>

        <div class="notif-settings__content" data-tab-content>
          ${tabContentHtml}
        </div>

        ${currentTab === 'settings' ? `
          <div class="notif-settings__footer">
            <button class="notif-settings__btn notif-settings__btn--secondary" data-action="cancel">${t('notificationSettings.cancel')}</button>
            <button class="notif-settings__btn notif-settings__btn--primary" data-action="save">${t('notificationSettings.saveSettings')}</button>
          </div>
        ` : ''}
      </div>
    `;
}

export function renderSettingsTabHtml(
  localPrefs: NotificationPreferences,
  outreachPrefs: OutreachPreferences | null,
  email: EmailSwitch
): string {
  return `
      <!-- Hero Section: Better Than Human Promise -->
      <div class="notif-settings__hero">
        <div class="notif-settings__hero-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            <circle cx="18" cy="4" r="2" fill="currentColor" stroke="none" class="notif-settings__hero-pulse"/>
          </svg>
        </div>
        <h3 class="notif-settings__hero-title">${t('notificationSettings.heroTitle')}</h3>
        <p class="notif-settings__hero-desc">${t('notificationSettings.heroDesc')}</p>
      </div>

      <!-- Master Toggle -->
      <div class="notif-settings__group">
        <div class="notif-settings__row notif-settings__row--main">
          <div class="notif-settings__row-icon">${ICONS.bell}</div>
          <div class="notif-settings__row-text">
            <span class="notif-settings__label">${t('notificationSettings.enableNotifications')}</span>
            <span class="notif-settings__desc">${t('notificationSettings.enableDesc')}</span>
          </div>
          <label class="notif-settings__toggle">
            <input type="checkbox" data-pref="enabled" ${localPrefs.enabled ? 'checked' : ''}>
            <span class="notif-settings__toggle-track" aria-hidden="true"></span>
          </label>
        </div>
      </div>

      <!-- What I'll watch: its other switches (check-ins, daily practice, predictions, huddles)
           were kept in this browser and read by no sender, so they're gone; no streaks, no section -->
      ${isNoStreaksOn() ? '' : `<div class="notif-settings__group" data-requires="enabled">
        <div class="notif-settings__section-header">
          <h3>${t('notificationSettings.whatIllWatch')}</h3>
          <span class="notif-settings__section-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="12" height="12">
              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>
            </svg>
            ${t('notificationSettings.superhuman')}
          </span>
        </div>
        
        <div class="notif-settings__capability-row">
          <div class="notif-settings__capability-icon notif-settings__capability-icon--streak">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>
          </div>
          <div class="notif-settings__row-text">
            <span class="notif-settings__label">${t('notificationSettings.streakMilestones')}</span>
            <span class="notif-settings__desc">${t('notificationSettings.streakMilestonesDesc')}</span>
          </div>
          <label class="notif-settings__toggle">
            <input type="checkbox" data-pref="streakMilestones" ${localPrefs.streakMilestones ? 'checked' : ''}>
            <span class="notif-settings__toggle-track" aria-hidden="true"></span>
          </label>
        </div>
      </div>`}

      <!-- Quiet Hours: Guardian Respects Boundaries (texts and calls too, so not tied to push) -->
      <div class="notif-settings__group">
        <div class="notif-settings__section-header">
          <h3>${t('notificationSettings.quietHours')}</h3>
        </div>
        <p class="notif-settings__group-desc">
          ${t('notificationSettings.quietHoursDesc')}
        </p>

        <div class="notif-settings__time-row">
          <div class="notif-settings__time-field">
            <label for="quiet-start">${t('notificationSettings.from')}</label>
            <input type="time" id="quiet-start" data-pref="quietHoursStart" value="${escapeHtml(localPrefs.quietHoursStart ? localPrefs.quietHoursStart : '22:00')}">
          </div>
          <div class="notif-settings__time-field">
            <label for="quiet-end">${t('notificationSettings.to')}</label>
            <input type="time" id="quiet-end" data-pref="quietHoursEnd" value="${escapeHtml(localPrefs.quietHoursEnd ? localPrefs.quietHoursEnd : '08:00')}">
          </div>
        </div>
        
        <div class="notif-settings__quiet-note">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="14" height="14">
            <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/>
            <path d="M12 6v6l4 2"/>
          </svg>
          <span>${t('notificationSettings.quietNote')}</span>
        </div>
      </div>

      <!-- Extended Reach Section -->
      <div class="notif-settings__group">
        <div class="notif-settings__section-header">
          <h3>${t('notificationSettings.beyondTheApp')}</h3>
        </div>
        <p class="notif-settings__group-desc">
          ${t('notificationSettings.beyondTheAppDesc')}
        </p>

        <div data-email-slot>${emailSwitchHtml(email, ICONS.mail)}</div>

        <div class="notif-settings__capability-row">
          <div class="notif-settings__capability-icon notif-settings__capability-icon--sms">
            ${ICONS.message}
          </div>
          <div class="notif-settings__row-text">
            <span class="notif-settings__label">${t('notificationSettings.smsMessages')}</span>
            <span class="notif-settings__desc">${t('notificationSettings.smsSetUpDesc', 'Texts are turned on next to your number, where you can see what they include.')}</span>
          </div>
          <!-- Texts go on only in Contact Settings, beside the disclosure (carriers require it). -->
          <button type="button" class="notif-settings__upcoming-btn" data-action="open-contact-texts">${t('notificationSettings.smsSetUp', 'Set up texts')}</button>
        </div>

        <div class="notif-settings__capability-row">
          <div class="notif-settings__capability-icon notif-settings__capability-icon--milestone">
            ${ICONS.sparkles}
          </div>
          <div class="notif-settings__row-text">
            <span class="notif-settings__label">${t('notificationSettings.milestoneCelebrations')}</span>
            <span class="notif-settings__desc">${t('notificationSettings.milestoneDesc')}</span>
          </div>
          <label class="notif-settings__toggle">
            <input type="checkbox" data-outreach="milestoneNotifications" ${outreachPrefs?.milestoneNotifications ? 'checked' : ''}>
            <span class="notif-settings__toggle-track" aria-hidden="true"></span>
          </label>
        </div>
      </div>
    `;
}
