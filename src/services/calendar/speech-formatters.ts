/**
 * Pure speech formatters for calendar events and daily overviews.
 * Extracted from calendar-service.ts so read-only barrels never re-export outbound writers.
 *
 * @module services/calendar/speech-formatters
 */

import type { CalendarEvent } from './types.js';

/**
 * Format event for speech output.
 * Accepts both legacy CalendarEvent and unified CalendarEvent.
 */
export function formatEventForSpeech(
  event: Pick<CalendarEvent, 'title' | 'startTime' | 'endTime' | 'location' | 'attendees'>
): string {
  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  };

  const startTime = event.startTime.toLocaleTimeString('en-US', timeOptions);
  const endTime = event.endTime.toLocaleTimeString('en-US', timeOptions);

  let result = `${event.title} from ${startTime} to ${endTime}`;

  if (event.location) {
    result += ` at ${event.location}`;
  }

  if (event.attendees.length > 0) {
    const attendeeCount = event.attendees.length;
    result += ` with ${attendeeCount} ${attendeeCount === 1 ? 'attendee' : 'attendees'}`;
  }

  return result;
}

/**
 * Format day overview for speech.
 * Accepts both legacy DayOverview and unified DayOverview.
 */
export function formatDayOverviewForSpeech(overview: {
  date: Date;
  totalMeetings: number;
  firstEvent?: CalendarEvent | { startTime: Date; title: string };
  isOverloaded?: boolean;
  freeTimeMinutes?: number;
  hasBackToBack?: boolean;
}): string {
  const dayName = overview.date.toLocaleDateString('en-US', { weekday: 'long' });

  if (overview.totalMeetings === 0) {
    return `${dayName} is clear. No meetings scheduled.`;
  }

  let result = `${dayName}: ${overview.totalMeetings} meeting${overview.totalMeetings !== 1 ? 's' : ''}`;

  if (overview.firstEvent) {
    const firstTime = overview.firstEvent.startTime.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    result += `. First at ${firstTime}`;
  }

  if (overview.isOverloaded) {
    result += '. Heavy day.';
  }

  if (overview.hasBackToBack) {
    result += ' Some back-to-back.';
  }

  return result;
}
