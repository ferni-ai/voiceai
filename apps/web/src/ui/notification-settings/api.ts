/**
 * Notification Settings API & Persistence Helpers
 *
 * Server reads/writes for upcoming check-ins, preference saving,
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
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { cancelUpcomingItem, moveUpcomingItem } from '../upcoming-outreach-actions.js';
import { toUpcomingOutreachItem } from '../upcoming-outreach-item.js';
import { showRescheduleDialog } from './panel-actions.js';
import type { ScheduledOutreach } from './types.js';

const log = createLogger('NotifySettings');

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
  outreachPrefs: OutreachPreferences | null
): void {
  getPushNotificationsService().setPreferences(localPrefs);
  void applyPushPreference(localPrefs.enabled);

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
