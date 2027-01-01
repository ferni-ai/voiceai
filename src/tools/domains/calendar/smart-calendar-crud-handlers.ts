/**
 * Core CRUD and schedule-view handlers for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-crud-handlers
 */

import { flagOn } from '../../../config/env-flag.js';
import {
  formatDayOverviewForSpeech,
  formatEventForSpeech,
} from '../../../services/calendar/calendar-service.js';
import {
  createEvent,
  deleteEvent,
  getDayOverview,
  getWeekOverview,
  updateEvent,
  type CreateEventInput,
} from '../../../services/calendar/index.js';
import { userTimeZone } from '../../../utils/caller-time-zone.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { formatStoredLocalTime, zonedWallTimeToUtc } from '../../../utils/time-zone.js';
import type { ToolContext } from '../../registry/types.js';
import { guardedLocation, guardedTitle } from './title-guard/index.js';

const log = getLogger();

/**
 * An event title as the model hears it. Anyone who sends an invite writes the
 * title, so with CALENDAR_TITLE_GUARD on it goes through the title guard
 * (title-guard/index.ts); off, it is quoted as stored.
 */
function spokenTitle(title: string, guarded: boolean): string {
  return guarded ? guardedTitle(title) : title;
}

export async function executeGetCalendarToday(ctx: ToolContext): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your calendar. Could you help me with that?';
  }

  const overview = await getDayOverview(userId, new Date());
  if (overview.totalMeetings === 0) {
    return 'Your calendar is clear today. No meetings scheduled.';
  }

  const guarded = flagOn('CALENDAR_TITLE_GUARD');
  const events = overview.events.filter((e) => !e.isAllDay);
  const eventDescriptions = events.map((e) =>
    formatEventForSpeech({
      ...e,
      title: spokenTitle(e.title, guarded),
      location: guarded && e.location ? guardedLocation(e.location) || undefined : e.location,
    })
  );

  let response = `You have ${overview.totalMeetings} meeting${overview.totalMeetings !== 1 ? 's' : ''} today. `;
  if (overview.firstEvent) {
    const firstTime = overview.firstEvent.startTime.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    response += `First up at ${firstTime}: ${spokenTitle(overview.firstEvent.title, guarded)}. `;
  }
  if (overview.isOverloaded) response += "Heads up, it's a packed day. ";
  if (overview.hasBackToBack) response += 'You have some back-to-back meetings. ';

  response += `Here's the rundown: ${eventDescriptions.join('. ')}`;
  log.info({ userId, eventCount: overview.totalMeetings }, 'Retrieved today calendar');
  return response;
}

export async function executeGetCalendarWeek(ctx: ToolContext): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your calendar.';
  }

  const overview = await getWeekOverview(userId);
  if (overview.totalMeetings === 0) {
    return 'Your week is completely clear. No meetings scheduled.';
  }

  let response = `This week you have ${overview.totalMeetings} meetings total. `;
  response += `That's about ${overview.averageMeetingsPerDay.toFixed(1)} per day on average. `;

  if (overview.busiestDay) {
    response += `${overview.busiestDay.day} is your busiest with ${overview.busiestDay.meetings} meetings. `;
  }
  if (overview.lightestDay && overview.lightestDay.meetings === 0) {
    response += `${overview.lightestDay.day} is clear. `;
  }
  if (overview.backToBackDays.length > 0) {
    response += `Watch out for back-to-back meetings on ${overview.backToBackDays.join(' and ')}. `;
  }

  response += 'Day by day: ';
  for (const day of overview.days) {
    const dayOfWeek = day.date.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      response += `${formatDayOverviewForSpeech(day)} `;
    }
  }

  log.info({ userId, totalMeetings: overview.totalMeetings }, 'Retrieved week calendar');
  return response;
}

export async function executeCreateCalendarEvent(
  ctx: ToolContext,
  params: {
    title: string;
    date: string;
    startTime: string;
    durationMinutes?: number;
    description?: string;
    location?: string;
    attendees?: string[];
  }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to add to your calendar.';
  }

  const [year, month, day] = params.date.split('-').map(Number);
  const [hour, minute] = params.startTime.split(':').map(Number);
  const zone = userTimeZone(ctx);
  const startTime = zonedWallTimeToUtc({ year, month, day, hour, minute }, zone);
  const durationMinutes = params.durationMinutes || 60;

  const eventInput: CreateEventInput = {
    title: params.title,
    startTime,
    durationMinutes,
    description: params.description,
    location: params.location,
    attendees: params.attendees,
  };

  const created = await createEvent(userId, eventInput);
  if (!created) {
    return "Couldn't create the event. There might be an issue with your calendar connection.";
  }

  const formattedTime = formatStoredLocalTime(startTime, zone);
  log.info({ userId, titleLength: params.title.length }, 'Created calendar event');
  return `Saved to the Ferni calendar only, not Google Calendar: "${params.title}", ${formattedTime}, ${durationMinutes} minutes.`;
}

export async function executeUpdateCalendarEvent(
  ctx: ToolContext,
  params: {
    eventId: string;
    title?: string;
    date?: string;
    startTime?: string;
    durationMinutes?: number;
    description?: string;
    location?: string;
  }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to update your calendar.';
  }

  const updates: Partial<CreateEventInput> = {};
  const zone = userTimeZone(ctx);
  if (params.title) updates.title = params.title;
  if (params.description) updates.description = params.description;
  if (params.location) updates.location = params.location;

  if (params.date && params.startTime) {
    const [year, month, day] = params.date.split('-').map(Number);
    const [hour, minute] = params.startTime.split(':').map(Number);
    updates.startTime = zonedWallTimeToUtc({ year, month, day, hour, minute }, zone);
  }
  if (params.durationMinutes && updates.startTime) {
    updates.endTime = new Date(updates.startTime.getTime() + params.durationMinutes * 60 * 1000);
  }

  const updated = await updateEvent(userId, params.eventId, updates);
  if (!updated) {
    return "Couldn't update that event. It may have been deleted or there's a calendar connection issue.";
  }

  log.info({ userId, eventId: params.eventId }, 'Updated calendar event');
  return `Updated. ${updated.title} is now scheduled for ${formatStoredLocalTime(updated.startTime, zone)}.`;
}

export async function executeDeleteCalendarEvent(
  ctx: ToolContext,
  params: { eventId: string; eventTitle?: string }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to modify your calendar.';
  }

  const deleted = await deleteEvent(userId, params.eventId);
  if (!deleted) {
    return "Couldn't delete that event. It may already be gone or there's a connection issue.";
  }

  const title = params.eventTitle || 'The event';
  log.info({ userId, eventId: params.eventId }, 'Deleted calendar event');
  return `${title} has been removed from your calendar.`;
}
