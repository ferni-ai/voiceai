/**
 * Which days a habit is planned for, read from its frequency. The one copy of this rule:
 * the habit tools count streaks with it, and outreach uses it to tell a missed planned day
 * from a day off.
 *
 * Pure: no I/O. Days are the server's local calendar days, as the habit stores count them.
 *
 * @module services/habits/habit-schedule
 */

/** The parts of a habit that say when it is planned. */
interface HabitSchedule {
  /** daily, weekdays, weekends, weekly (the weekday it was created) or custom. */
  readonly frequency: string;
  /** 0 = Sunday to 6 = Saturday, for a custom frequency. */
  readonly customDays?: readonly number[];
  readonly createdAt: string | Date;
}

/** True when the habit is planned on that date. An unknown frequency counts as daily. */
export function isPlannedOn(habit: HabitSchedule, date: Date): boolean {
  const dayOfWeek = date.getDay();
  switch (habit.frequency) {
    case 'weekdays':
      return dayOfWeek >= 1 && dayOfWeek <= 5;
    case 'weekends':
      return dayOfWeek === 0 || dayOfWeek === 6;
    case 'weekly':
      return dayOfWeek === new Date(habit.createdAt).getDay();
    case 'custom':
      return habit.customDays?.includes(dayOfWeek) ?? false;
    default:
      return true;
  }
}
