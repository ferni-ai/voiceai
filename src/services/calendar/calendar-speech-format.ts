/**
 * Pure speech formatting helpers for calendar events and day overviews.
 * Kept I/O-free so barrels and read-only callers never pull in calendar write paths.
 *
 * @module services/calendar/calendar-speech-format
 */

interface SpeechCalendarEvent {
  title: string;
  startTime: Date;
  endTime: Date;
  location?: string;
  attendees: unknown[];
}

interface SpeechDayOverview {
  date: Date;
  totalMeetings: number;
  firstEvent?: { startTime: Date; title: string };
  isOverloaded?: boolean;
  freeTimeMinutes?: number;
  hasBackToBack?: boolean;
}

/**
 * Format event for speech output.
 * Accepts both old CalendarEvent and new unified CalendarEvent.
 */
export function formatEventForSpeech(event: SpeechCalendarEvent): string {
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
 * Accepts both old DayOverview and new unified DayOverview.
 */
export function formatDayOverviewForSpeech(overview: SpeechDayOverview): string {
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
