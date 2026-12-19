/**
 * Notifications & Check-ins UI
 *
 * Thin facade orchestrating notification preferences and upcoming check-ins,
 * delegating API calls, views, DOM actions, and verbatim styles to
 * ./notification-settings/.
 *
 * @module notification-settings.ui
 */

import { outreachService, type OutreachPreferences } from '../services/outreach.service.js';
import {
  getPushNotificationsService,
  type NotificationPreferences,
} from '../services/push-notifications.service.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { emailSwitchState, mountEmailSwitch } from './email-checkins-switch.js';
import {
  cancelUpcomingOutreach,
  fetchServerQuietHours,
  fetchUpcomingOutreach,
  persistNotificationSettings,
  rescheduleUpcomingOutreach,
} from './notification-settings/api.js';
import { ICONS } from './notification-settings/icons.js';
import {
  applyOutreachInputChange,
  applyPrefInputChange,
  bindNotificationPanelEvents,
  createNotificationPanel,
  syncQuietHoursInputs,
  updateDependentSections,
} from './notification-settings/panel-actions.js';
import {
  renderNotificationShellHtml,
  renderSettingsTabHtml,
} from './notification-settings/settings-view.js';
import { buildNotificationStyles } from './notification-settings/styles.js';
import type {
  NotificationCssTokens,
  NotificationSettingsTab,
  NotificationSettingsUICallbacks,
  ScheduledOutreach,
} from './notification-settings/types.js';
import { renderUpcomingTabHtml } from './notification-settings/upcoming-view.js';

export type { NotificationSettingsUICallbacks };

const { trackedTimeout, clearAll: clearAllTimeouts } = createTimeoutTracker();

const NOTIFICATION_CSS_TOKENS: NotificationCssTokens = {
  cAccentHover: 'var(--color-accent-hover, #3a7050)',
  cAccentPrimary: 'var(--color-accent-primary, #2d5a3d)',
  cBgDarkElevated: 'var(--color-background-elevated, #352e28)',
  cBgElevated: 'var(--color-background-elevated, #fffdfb)',
  cBgDarkSecondary: 'var(--color-background-secondary, #1e1a16)',
  cBgSecondary: 'var(--color-background-secondary, #f5f2ed)',
  cBgDarkTertiary: 'var(--color-background-tertiary, #2a241f)',
  cBgTertiary: 'var(--color-background-tertiary, #ebe6df)',
  cBgCard: 'var(--color-bg-elevated, #FFFDFB)',
  cBorderSubtle05: 'var(--color-border-subtle, rgba(44, 37, 32, 0.05))',
  cBorderSubtle08: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cFerni: 'var(--color-ferni, #4a6741)',
  cErr: 'var(--color-semantic-error, #dc2626)',
  cErrGlow: 'var(--color-semantic-error-glow, rgba(239, 68, 68, 0.1))',
  cSuccess: 'var(--color-semantic-success, #16a34a)',
  cSuccessGlow: 'var(--color-semantic-success-glow, rgba(34, 197, 94, 0.1))',
  cWarn: 'var(--color-semantic-warning, #d97706)',
  cWarnGlow: 'var(--color-semantic-warning-glow, rgba(245, 158, 11, 0.1))',
  cTextMuted: 'var(--color-text-muted, #756a5e)',
  cTextPrimary: 'var(--color-text-primary, #2c2520)',
  cTextDarkPrimary: 'var(--color-text-primary, #faf6f0)',
  cTextSecondary: 'var(--color-text-secondary, #5c544a)',
  cTextDarkSecondary: 'var(--color-text-secondary, #f0ebe4)',
  cPersonaAlex: 'var(--persona-alex, #5a6b8a)',
  cPersonaJordan: 'var(--persona-jordan, #c4856a)',
  cPersonaMaya: 'var(--persona-maya, #a67a6a)',
  cPersonaNayan: 'var(--persona-nayan, #b8956a)',
  cPersonaPeter: 'var(--persona-peter, #3a6b73)',
  cPersonaPrimary: 'var(--persona-primary, #4a6741)',
  cPersonaPrimaryDark: 'var(--persona-primary-dark, #8cb380)',
  cPersonaSecondary: 'var(--persona-secondary, #3d5a35)',
  cPersonaTint04: 'var(--persona-tint, rgba(74, 103, 65, 0.04))',
  cPersonaTint05: 'var(--persona-tint, rgba(74, 103, 65, 0.05))',
  cPersonaTint10: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  cPersonaTint12: 'var(--persona-tint, rgba(74, 103, 65, 0.12))',
  cPersonaTint15: 'var(--persona-tint, rgba(74, 103, 65, 0.15))',
  cPersonaTintDark08: 'var(--persona-tint-dark, rgba(140, 179, 128, 0.08))',
  cPersonaTintDark10: 'var(--persona-tint-dark, rgba(140, 179, 128, 0.1))',
  cPersonaTintDark20: 'var(--persona-tint-dark, rgba(140, 179, 128, 0.2))',
  cPersonaTintDark25: 'var(--persona-tint-dark, rgba(140, 179, 128, 0.25))',
  cDarkPred: '#6a9ba3',
  cDarkTeam: '#8a9bba',
  cDarkRitual: '#c9a99a',
  cDarkStreak: '#daa88a',
  cMayaBg: 'rgba(166, 122, 106, 0.1)',
  cNayanBg: 'rgba(184, 149, 106, 0.1)',
  cJordanBg: 'rgba(196, 133, 106, 0.1)',
  cToggleShadow: 'rgba(44, 37, 32, 0.1)',
  cDialogBackdrop: 'rgba(44, 37, 32, 0.5)',
  cModalBackdrop: 'rgba(44, 37, 32, 0.75)',
  cPeterBg: 'rgba(58, 107, 115, 0.1)',
  cAlexBg: 'rgba(90, 107, 138, 0.1)',
  sCard: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  fs10: '10px',
  d150: '150ms',
  d250: '250ms',
  d350: '350ms',
  d450: '450ms',
  dSpin: '0.8s',
  dPulse: '2s',
  dGuard: '3s',
  dGuardDelay: '0.3s',
  activeTabRule: `      .notif-settings__tab--active {
        background: var(--persona-primary, #4a6741);
        color: var(--persona-on-primary, #ffffff);
      }`,
  midnightTabRule:
    '      [data-theme="midnight"] .notif-settings__tab:not(.notif-settings__tab--active) { color: var(--color-text-secondary, #f0ebe4); }',
};

class NotificationSettingsUI {
  private panel: HTMLElement | null = null;
  private callbacks: NotificationSettingsUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private localPrefs: NotificationPreferences | null = null;
  private outreachPrefs: OutreachPreferences | null = null;
  private currentTab: NotificationSettingsTab = 'settings';
  private upcomingItems: ScheduledOutreach[] = [];
  private isLoadingUpcoming = false;
  private upcomingLoadFailed = false;
  private quietHoursEdited = false;
  private email = emailSwitchState();

  initialize(): void {
    if (this.panel) return;
    document.querySelectorAll('.notif-settings').forEach((el) => el.remove());
    document.querySelectorAll('.notif-settings-styles').forEach((el) => el.remove());
    this.injectStyles();
    this.panel = createNotificationPanel(() => this.hide());
  }

  setCallbacks(callbacks: NotificationSettingsUICallbacks): void {
    this.callbacks = callbacks;
  }

  show(options?: { tab?: NotificationSettingsTab }): void {
    this.initialize();
    if (!this.panel) return;
    if (options?.tab) this.currentTab = options.tab;

    this.localPrefs = getPushNotificationsService().getPreferences();
    this.outreachPrefs = outreachService.getPreferences();
    this.renderContent();
    this.panel.classList.add('notif-settings--visible');

    void this.loadUpcomingData();
    this.quietHoursEdited = false;
    void this.loadServerQuietHours();
    const email = (this.email = emailSwitchState());
    void mountEmailSwitch(email, ICONS.mail, () => (email === this.email ? this.panel : null));
  }

  private async loadServerQuietHours(): Promise<void> {
    const prefs = await fetchServerQuietHours();
    if (!prefs || !this.localPrefs || this.quietHoursEdited) return;
    this.localPrefs.quietHoursStart = prefs.quietHoursStart;
    this.localPrefs.quietHoursEnd = prefs.quietHoursEnd;
    syncQuietHoursInputs(this.panel, prefs.quietHoursStart, prefs.quietHoursEnd);
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('notif-settings--visible');
    this.currentTab = 'settings';
    clearAllTimeouts();
    this.callbacks.onClose?.();
  }

  private async loadUpcomingData(): Promise<void> {
    if (this.isLoadingUpcoming) return;
    this.isLoadingUpcoming = true;
    try {
      const { items, failed } = await fetchUpcomingOutreach();
      this.upcomingItems = items;
      this.upcomingLoadFailed = failed;
    } finally {
      this.isLoadingUpcoming = false;
      if (this.currentTab === 'upcoming' && this.panel) this.renderContent();
    }
  }

  private switchTab(tab: NotificationSettingsTab): void {
    this.currentTab = tab;
    this.renderContent();
    if (tab === 'upcoming' && this.upcomingItems.length === 0 && !this.isLoadingUpcoming) {
      void this.loadUpcomingData();
    }
  }

  private renderContent(): void {
    if (!this.panel || !this.localPrefs) return;
    const tabHtml =
      this.currentTab === 'settings'
        ? renderSettingsTabHtml(this.localPrefs, this.outreachPrefs, this.email)
        : renderUpcomingTabHtml(
            { isLoading: this.isLoadingUpcoming, loadFailed: this.upcomingLoadFailed, items: this.upcomingItems },
            NOTIFICATION_CSS_TOKENS
          );
    this.panel.innerHTML = renderNotificationShellHtml(this.currentTab, tabHtml);
    bindNotificationPanelEvents(this.panel, this.email, {
      onClose: () => this.hide(),
      onSwitchTab: (tab) => this.switchTab(tab),
      onPrefChange: (input) => this.handlePrefChange(input),
      onOutreachChange: (input) => applyOutreachInputChange(this.outreachPrefs, input),
      onSave: () => this.save(),
      onOpenContactTexts: () => {
        this.hide();
        void import('./lazy-screens.js').then((m) => m.openContactSettings());
      },
      onReschedule: (id) =>
        void rescheduleUpcomingOutreach(this.upcomingItems, id, trackedTimeout).then((ok) => {
          if (ok) void this.loadUpcomingData();
        }),
      onCancelOutreach: (id) =>
        void cancelUpcomingOutreach(this.upcomingItems, id).then((ok) => {
          if (ok) void this.loadUpcomingData();
        }),
    });
    updateDependentSections(this.panel, Boolean(this.localPrefs.enabled));
  }

  private handlePrefChange(input: HTMLInputElement): void {
    if (!this.localPrefs) return;
    const { quietHoursEdited, enabledChanged } = applyPrefInputChange(this.localPrefs, input);
    if (quietHoursEdited) this.quietHoursEdited = true;
    if (enabledChanged && this.panel) updateDependentSections(this.panel, Boolean(this.localPrefs.enabled));
  }

  private save(): void {
    if (!this.localPrefs) return;
    persistNotificationSettings(this.localPrefs, this.outreachPrefs, this.quietHoursEdited);
    this.callbacks.onSave?.(this.localPrefs);
    this.hide();
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.className = 'notif-settings-styles';
    this.styleElement.textContent = buildNotificationStyles(NOTIFICATION_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.styleElement = null;
    clearAllTimeouts();
  }
}

let instance: NotificationSettingsUI | null = null;

export function getNotificationSettingsUI(): NotificationSettingsUI {
  instance ??= new NotificationSettingsUI();
  return instance;
}

export function initNotificationSettingsUI(): void {
  getNotificationSettingsUI().initialize();
}

export function showNotificationSettings(options?: { tab?: NotificationSettingsTab }): void {
  getNotificationSettingsUI().show(options);
}

export function hideNotificationSettings(): void {
  getNotificationSettingsUI().hide();
}

export default NotificationSettingsUI;
