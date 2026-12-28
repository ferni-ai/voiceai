/**
 * Notification Settings Upcoming Tab Views
 *
 * Loading, error, empty-state, and scheduled check-in list HTML builders.
 *
 * @module notification-settings/upcoming-view
 */

import { formatDate, t } from '../../i18n/index.js';
import { escapeHtml } from '../../utils/escape-html.js';
import { CHANNEL_ICONS, ICONS } from './icons.js';
import type { NotificationCssTokens, ScheduledOutreach } from './types.js';

const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

type UpcomingDelayTokens = Pick<NotificationCssTokens, 'd150' | 'd250' | 'd350' | 'd450'>;

interface UpcomingViewState {
  isLoading: boolean;
  loadFailed: boolean;
  items: ScheduledOutreach[];
}

function formatOutreachTime(date: Date): string {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const isToday = date.toDateString() === now.toDateString();
  const isTomorrow = date.toDateString() === tomorrow.toDateString();

  const timeStr = formatDate(date, TIME_FORMAT);

  if (isToday) {
    return t('outreachSchedule.todayAt', { time: timeStr });
  } else if (isTomorrow) {
    return t('outreachSchedule.tomorrowAt', { time: timeStr });
  } else {
    return formatDate(date, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

function renderUpcomingEmptyState(delays: UpcomingDelayTokens): string {
  return `
      <div class="notif-settings__empty-hero">
        <!-- Animated Guardian Icon -->
        <div class="notif-settings__guardian-visual">
          <div class="notif-settings__guardian-ring notif-settings__guardian-ring--outer"></div>
          <div class="notif-settings__guardian-ring notif-settings__guardian-ring--inner"></div>
          <div class="notif-settings__guardian-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>
              <circle cx="12" cy="10" r="2" fill="currentColor" stroke="none"/>
            </svg>
          </div>
        </div>

        <h3 class="notif-settings__empty-title">${t('notificationSettings.learningTitle')}</h3>
        <p class="notif-settings__empty-subtitle">
          ${t('notificationSettings.learningDesc')}
        </p>
        <p class="notif-settings__empty-subtitle" style="margin-top: var(--space-2)">${t('notificationSettings.upcomingEmptyNote')}</p>
      </div>

      <!-- Four Superhuman Capabilities -->
      <div class="notif-settings__capabilities">
        <div class="notif-settings__capability" style="animation-delay: ${delays.d150}">
          <div class="notif-settings__capability-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <circle cx="12" cy="12" r="10"/>
              <path d="M12 6v6l4 2"/>
            </svg>
          </div>
          <span class="notif-settings__capability-name">${t('notificationSettings.perfectTiming')}</span>
          <span class="notif-settings__capability-desc">${t('notificationSettings.perfectTimingDesc')}</span>
        </div>

        <div class="notif-settings__capability" style="animation-delay: ${delays.d250}">
          <div class="notif-settings__capability-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          </div>
          <span class="notif-settings__capability-name">${t('notificationSettings.patternDetection')}</span>
          <span class="notif-settings__capability-desc">${t('notificationSettings.patternDesc')}</span>
        </div>

        <div class="notif-settings__capability" style="animation-delay: ${delays.d350}">
          <div class="notif-settings__capability-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>
            </svg>
          </div>
          <span class="notif-settings__capability-name">${t('notificationSettings.guardianPresence')}</span>
          <span class="notif-settings__capability-desc">${t('notificationSettings.guardianDesc')}</span>
        </div>

        <div class="notif-settings__capability" style="animation-delay: ${delays.d450}">
          <div class="notif-settings__capability-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          </div>
          <span class="notif-settings__capability-name">${t('notificationSettings.noAgenda')}</span>
          <span class="notif-settings__capability-desc">${t('notificationSettings.noAgendaDesc')}</span>
        </div>
      </div>

      <!-- Call to Action -->
      <div class="notif-settings__empty-cta">
        <p class="notif-settings__empty-cta-text">${t('notificationSettings.emptyCta')}</p>
      </div>
    `;
}

function renderUpcomingItem(item: ScheduledOutreach): string {
  const name = escapeHtml(item.personaName || t('team.members.ferni.name'));
  const initial = escapeHtml((item.personaName || t('team.members.ferni.name')).charAt(0));
  const id = escapeHtml(item.id);
  const channelIcon = CHANNEL_ICONS[item.channel] ?? CHANNEL_ICONS.push;
  const timeStr = formatOutreachTime(item.scheduledFor);

  return `
      <div class="notif-settings__upcoming-item" data-outreach-id="${id}" data-persona="${escapeHtml(item.personaId)}">
        <div class="notif-settings__upcoming-header">
          <div class="notif-settings__upcoming-avatar">${initial}</div>
          <div class="notif-settings__upcoming-info">
            <span class="notif-settings__upcoming-persona">${name}</span>
            <span class="notif-settings__upcoming-meta">
              <span class="notif-settings__upcoming-channel">${channelIcon}</span>
              <span class="notif-settings__upcoming-time">${ICONS.clock} ${timeStr}</span>
            </span>
          </div>
          <span class="notif-settings__upcoming-priority notif-settings__upcoming-priority--${item.priority}">${escapeHtml(item.priority)}</span>
        </div>
        <p class="notif-settings__upcoming-preview">${escapeHtml(item.preview.body || item.reason)}</p>
        ${item.canReschedule || item.canCancel ? `
          <div class="notif-settings__upcoming-actions">
            ${item.canReschedule ? `
              <button class="notif-settings__upcoming-btn" data-action="reschedule" data-id="${id}">
                ${ICONS.edit} ${t('outreachSchedule.reschedule')}
              </button>
            ` : ''}
            ${item.canCancel ? `
              <button class="notif-settings__upcoming-btn notif-settings__upcoming-btn--danger" data-action="cancel" data-id="${id}">
                ${ICONS.trash} ${t('common.cancel')}
              </button>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;
}

export function renderUpcomingTabHtml(
  state: UpcomingViewState,
  delays: UpcomingDelayTokens
): string {
  if (state.isLoading) {
    return `
        <div class="notif-settings__loading">
          <div class="notif-settings__loading-spinner"></div>
          <span>${t('notificationSettings.lookingForCheckins')}</span>
        </div>
      `;
  }

  if (state.loadFailed) {
    return `<p class="notif-settings__empty-subtitle">${t('notificationSettings.upcomingLoadFailed')}</p>`;
  }

  if (state.items.length === 0) {
    return renderUpcomingEmptyState(delays);
  }

  const itemsHtml = state.items.map((item) => renderUpcomingItem(item)).join('');

  return `
      <div class="notif-settings__upcoming-intro">
        <div class="notif-settings__upcoming-intro-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>
          </svg>
        </div>
        <p>${t('notificationSettings.upcomingIntro')}</p>
      </div>
      <div class="notif-settings__upcoming-list">
        ${itemsHtml}
      </div>
    `;
}
