/**
 * The booking on the owner's calendar (`ERRANDS`, docs/plans/2026-12-28-errands-end-to-end.md).
 * Once the owner says yes to putting a booked errand on their calendar
 * (the `schedule` question), the `calendar` effect adds one event in Ferni's
 * calendar, which syncs to the providers they connected, with a reminder the
 * day before and an hour before. The event id becomes the effect's provider ref.
 *
 * @module execution/errand-calendar
 */

import type { Effect, Errand } from '../services/errands/index.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'errand-calendar' });

type CalendarEffect = Extract<Effect, { kind: 'calendar' | 'reminder' }>;

/** The event the errand adds, in the calendar store's shape. */
export interface BookingEvent {
  readonly title: string;
  readonly description?: string;
  readonly startTime: Date;
  readonly durationMinutes: number;
  readonly reminders: ReadonlyArray<{ readonly method: 'popup'; readonly minutesBefore: number }>;
}

const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

const neverSent = (why: string): Error =>
  Object.assign(new Error(`errand_calendar_${why}`), { neverSent: true });

/** Adds the booking; throws (never sent) when the errand has no booked slot at that place. */
export async function putBookingOnCalendar(
  add: (userId: string, event: BookingEvent) => Promise<{ readonly id: string } | null>,
  e: Errand,
  f: CalendarEffect
): Promise<{ readonly providerRef: string }> {
  const booked = e.outcome?.status === 'booked' && e.outcome.placeId === f.placeId;
  const start = booked ? Date.parse(f.at) : NaN;
  if (!Number.isFinite(start)) throw neverSent('no_booked_slot');
  const place = e.candidates.find((c) => c.placeId === f.placeId)?.name ?? 'the place';
  const code = e.outcome?.confirmation;
  const event = await add(e.userId, {
    title: `${e.goal} at ${place}`,
    ...(code ? { description: `Confirmation: ${code}` } : {}),
    startTime: new Date(start),
    durationMinutes: HOUR_MINUTES,
    reminders: [
      { method: 'popup', minutesBefore: DAY_MINUTES },
      { method: 'popup', minutesBefore: HOUR_MINUTES },
    ],
  });
  if (!event) throw neverSent('not_saved');
  log.info({ errandId: e.id, placeId: f.placeId }, 'ERRAND_CALENDAR_ADDED');
  return { providerRef: event.id };
}
