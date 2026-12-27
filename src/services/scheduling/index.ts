/**
 * What other contexts use from scheduling. Only what something outside imports
 * is exported here; add to it rather than importing a file inside.
 *
 * @module services/scheduling
 */
import { startReminderScheduler, stopReminderScheduler } from './reminder-scheduler.js';

export { claimDueItems } from './due-items.js';
export { getUpcomingEvents, type CalendarEvent } from './calendar-reminders.js';
export { startReminderScheduler, stopReminderScheduler };

// Encapsulated public type re-exports
export type { ReminderReach } from './reminder-outcome.js';
export type { ScheduledReminder } from './reminder-scheduler.js';
