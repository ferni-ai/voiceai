/**
 * Notification Settings Styles Aggregator
 *
 * Composes all verbatim CSS modules in exact original order to preserve
 * byte-for-byte runtime stylesheet parity.
 *
 * @module notification-settings/styles
 */

import { getNotificationCapabilitiesStyles } from './styles-capabilities.js';
import { getNotificationControlsStyles } from './styles-controls.js';
import { getNotificationCoreStyles } from './styles-core.js';
import { getNotificationDialogMidnightStyles } from './styles-dialog-midnight.js';
import { getNotificationUpcomingStyles } from './styles-upcoming.js';
import type { NotificationCssTokens } from './types.js';

export function buildNotificationStyles(tokens: NotificationCssTokens): string {
  return `${getNotificationCoreStyles(tokens)}\n\n${getNotificationControlsStyles(tokens)}\n\n${getNotificationCapabilitiesStyles(tokens)}\n\n${getNotificationUpcomingStyles(tokens)}\n\n${getNotificationDialogMidnightStyles(tokens)}`;
}
