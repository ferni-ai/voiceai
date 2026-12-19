/**
 * Notification Settings Types
 *
 * Shared interfaces and facade-owned CSS literal token contract for
 * the notification settings panel.
 *
 * @module notification-settings/types
 */

import type { NotificationPreferences } from '../../services/push-notifications.service.js';
import type { UpcomingOutreachItem } from '../upcoming-outreach-item.js';

export interface NotificationSettingsUICallbacks {
  onClose?: () => void;
  onSave?: (preferences: NotificationPreferences) => void;
}

export type NotificationSettingsTab = 'settings' | 'upcoming';

export type ScheduledOutreach = UpcomingOutreachItem;

export interface RescheduleOption {
  label: string;
  offset?: number;
  time?: string;
}

export interface NotificationCssTokens {
  cAccentHover: string;
  cAccentPrimary: string;
  cBgDarkElevated: string;
  cBgElevated: string;
  cBgDarkSecondary: string;
  cBgSecondary: string;
  cBgDarkTertiary: string;
  cBgTertiary: string;
  cBgCard: string;
  cBorderSubtle05: string;
  cBorderSubtle08: string;
  cFerni: string;
  cErr: string;
  cErrGlow: string;
  cSuccess: string;
  cSuccessGlow: string;
  cWarn: string;
  cWarnGlow: string;
  cTextMuted: string;
  cTextPrimary: string;
  cTextDarkPrimary: string;
  cTextSecondary: string;
  cTextDarkSecondary: string;
  cPersonaAlex: string;
  cPersonaJordan: string;
  cPersonaMaya: string;
  cPersonaNayan: string;
  cPersonaPeter: string;
  cPersonaPrimary: string;
  cPersonaPrimaryDark: string;
  cPersonaSecondary: string;
  cPersonaTint04: string;
  cPersonaTint05: string;
  cPersonaTint10: string;
  cPersonaTint12: string;
  cPersonaTint15: string;
  cPersonaTintDark08: string;
  cPersonaTintDark10: string;
  cPersonaTintDark20: string;
  cPersonaTintDark25: string;
  cDarkPred: string;
  cDarkTeam: string;
  cDarkRitual: string;
  cDarkStreak: string;
  cMayaBg: string;
  cNayanBg: string;
  cJordanBg: string;
  cToggleShadow: string;
  cDialogBackdrop: string;
  cModalBackdrop: string;
  cPeterBg: string;
  cAlexBg: string;
  sCard: string;
  fs10: string;
  d150: string;
  d250: string;
  d350: string;
  d450: string;
  dSpin: string;
  dPulse: string;
  dGuard: string;
  dGuardDelay: string;
  activeTabRule: string;
  midnightTabRule: string;
}
