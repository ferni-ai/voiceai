/**
 * Notification Settings API & Persistence Helpers
 *
 * Server reads/writes for quiet hours, upcoming check-ins, preference saving,
 * and outreach reschedule/cancel actions.
 *
 * @module notification-settings/api
 */

import { t } from '../../i18n/index.js';
import { outreachService, type OutreachPreferences } from '../../services/outreach.service.js';
import {
  getPushNotificationsService,
  type NotificationPreferences,
} from '../../services/push-notifications.service.js';
import { applyPushPreference } from '../../services/push-preference.js';
import { getUserTimezone } from '../../services/timezone.service.js';
import { apiGet, apiPost } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { cancelUpcomingItem, moveUpcomingItem } from '../upcoming-outreach-actions.js';
import { toUpcomingOutreachItem } from '../upcoming-outreach-item.js';
import { showRescheduleDialog } from './panel-actions.js';
import type { ScheduledOutreach } from './types.js';

const log = createLogger('NotifySettings');

interface QuietHoursWindow {
  quietHoursStart: string;
  quietHoursEnd: string;
}

export async function fetchServerQuietHours(): Promise<QuietHoursWindow | null> {
  try {
    const response = await apiGet<{
      success?: boolean;
      preferences?: { quietHoursStart?: string; quietHoursEnd?: string };
    }>('/api/user/preferences');
    const prefs = response.ok && response.data?.success ? response.data.preferences : undefined;
    if (!prefs?.quietHoursStart || !prefs.quietHoursEnd) return null;
    return {
      quietHoursStart: prefs.quietHoursStart,
      quietHoursEnd: prefs.quietHoursEnd,
    };
  } catch (error) {
    log.warn({ error }, 'Failed to load quiet hours from server');
    return null;
  }
}

async function saveServerQuietHours(start: string, end: string): Promise<void> {
  try {
    const response = await apiPost('/api/user/preferences', {
      timezone: getUserTimezone(),
      quietHoursStart: start,
      quietHoursEnd: end,
    });
    if (!response.ok) log.warn({ error: response.error }, 'Failed to save quiet hours to server');
  } catch (error) {
    log.warn({ error }, 'Failed to save quiet hours to server');
  }
}

export async function fetchUpcomingOutreach(): Promise<{
  items: ScheduledOutreach[];
  failed: boolean;
}> {
  try {
    const response = await apiGet<{ upcoming?: Array<Record<string, unknown>> }>(
      '/api/outreach/upcoming'
    );
    const failed = !response.ok || !response.data;
    if (response.ok && response.data) {
      // Only the known fields, priority checked against its values (upcoming-outreach-item.ts)
      return {
        items: (response.data.upcoming ?? []).map(toUpcomingOutreachItem),
        failed,
      };
    }
    return { items: [], failed };
  } catch (error) {
    log.warn({ error }, 'Failed to load upcoming check-ins');
    return { items: [], failed: true };
  }
}

export function persistNotificationSettings(
  localPrefs: NotificationPreferences,
  outreachPrefs: OutreachPreferences | null,
  quietHoursEdited: boolean
): void {
  getPushNotificationsService().setPreferences(localPrefs);
  void applyPushPreference(localPrefs.enabled);

  // Texts, calls and check-ins are sent by the server, in the user's own time zone.
  // Only a window changed here: an unchanged (or never loaded) one would overwrite the saved one.
  const { quietHoursStart, quietHoursEnd } = localPrefs;
  if (quietHoursEdited && quietHoursStart && quietHoursEnd) {
    void saveServerQuietHours(quietHoursStart, quietHoursEnd);
  }

  if (outreachPrefs) {
    void outreachService.updatePreferences(outreachPrefs);
    log.info('Outreach preferences saved');
  }
}

export async function rescheduleUpcomingOutreach(
  items: ScheduledOutreach[],
  outreachId: string,
  scheduleTimeout: (fn: () => void, ms: number) => void
): Promise<boolean> {
  const item = items.find((i) => i.id === outreachId);
  const options = [
    { label: t('notificationSettings.inOneHour'), offset: 3600000 },
    { label: t('notificationSettings.inThreeHours'), offset: 3 * 3600000 },
    { label: t('notificationSettings.tomorrowMorning'), time: '09:00' },
  ];
  const choice = item && (await showRescheduleDialog(options, scheduleTimeout));
  if (!item || !choice) return false;
  // Moved or not (upcoming-outreach-actions.ts says which), the list shows what is really set
  await moveUpcomingItem(item, choice);
  return true;
}

export async function cancelUpcomingOutreach(
  items: ScheduledOutreach[],
  outreachId: string
): Promise<boolean> {
  const item = items.find((i) => i.id === outreachId);
  if (!item || !confirm(t('outreachSchedule.confirmCancel'))) return false;
  await cancelUpcomingItem(item);
  return true;
}
