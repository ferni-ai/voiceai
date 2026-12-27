/**
 * Zod parameter schemas for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-schemas
 */

import { z } from 'zod';

export const emptyCalendarSchema = z.object({});

export const createCalendarEventSchema = z.object({
  title: z.string().describe('Title of the event'),
  date: z.string().describe('Date in YYYY-MM-DD format'),
  startTime: z.string().describe('Start time in HH:MM format (24-hour)'),
  durationMinutes: z.number().optional().describe('Duration in minutes, defaults to 60'),
  description: z.string().optional().describe('Event description'),
  location: z.string().optional().describe('Event location'),
  attendees: z.array(z.string()).optional().describe('List of attendee email addresses'),
});

export const updateCalendarEventSchema = z.object({
  eventId: z.string().describe('ID of the event to update'),
  title: z.string().optional().describe('New title'),
  date: z.string().optional().describe('New date in YYYY-MM-DD format'),
  startTime: z.string().optional().describe('New start time in HH:MM format'),
  durationMinutes: z.number().optional().describe('New duration in minutes'),
  description: z.string().optional().describe('New description'),
  location: z.string().optional().describe('New location'),
});

export const deleteCalendarEventSchema = z.object({
  eventId: z.string().describe('ID of the event to delete'),
  eventTitle: z.string().optional().describe('Title for confirmation'),
});

export const findFreeTimeSchema = z.object({
  date: z.string().optional().describe('Date to check in YYYY-MM-DD format, defaults to today'),
  minDurationMinutes: z
    .number()
    .optional()
    .describe('Minimum slot duration needed, defaults to 30'),
});

export const checkAvailabilitySchema = z.object({
  date: z.string().describe('Date in YYYY-MM-DD format'),
  startTime: z.string().describe('Start time in HH:MM format'),
  durationMinutes: z.number().optional().describe('Duration to check, defaults to 60'),
});

export const dailyBriefingSchema = z.object({
  date: z.string().optional().describe('Date in YYYY-MM-DD format, defaults to today'),
});

export const suggestMeetingTimeSchema = z.object({
  durationMinutes: z.number().describe('How long the meeting needs to be'),
  preferMorning: z.boolean().optional().describe('Prefer morning times'),
  preferAfternoon: z.boolean().optional().describe('Prefer afternoon times'),
});

export const detectCalendarIssuesSchema = z.object({
  daysToCheck: z.number().optional().describe('Number of days ahead to check, defaults to 7'),
});

export const scheduleEventNaturalSchema = z.object({
  request: z.string().describe('The full scheduling request in natural language'),
  duration: z.number().optional().describe('Duration in minutes (default 60)'),
});

export const preMeetingBriefingSchema = z.object({
  windowMinutes: z.number().optional().describe('How far ahead to look (default 60 minutes)'),
});

export const postMeetingFollowUpSchema = z.object({
  windowMinutes: z
    .number()
    .optional()
    .describe('How far back to look for ended meetings (default 30)'),
});

export const recordMeetingOutcomeSchema = z.object({
  meetingTitle: z.string().describe('Title or description of the meeting'),
  attendeeEmail: z.string().describe('Email of the main person they met with'),
  attendeeName: z.string().optional().describe('Name of the person if known'),
  topics: z.array(z.string()).describe('Topics or subjects discussed in the meeting'),
  commitmentsMade: z
    .array(z.string())
    .optional()
    .describe('Commitments the user made to the other person'),
  commitmentsByThem: z
    .array(z.string())
    .optional()
    .describe('Commitments the other person made to the user'),
});

export const checkConflictsSchema = z.object({
  time: z.string().describe('The proposed time in natural language (e.g., "tomorrow at 3pm")'),
  duration: z.number().optional().describe('Duration in minutes (default 60)'),
  eventTitle: z.string().optional().describe('What the event is for'),
});

export const smartRescheduleSchema = z.object({
  eventIdOrTitle: z.string().describe('Event ID or title to reschedule'),
  reason: z.string().optional().describe('Why they want to reschedule'),
  preferredTimeOfDay: z
    .enum(['morning', 'afternoon', 'evening', 'any'])
    .optional()
    .describe('Preferred time of day for the new slot'),
  preferSameWeek: z.boolean().optional().describe('Keep it in the same week if possible'),
  avoidDays: z.array(z.string()).optional().describe('Days to avoid (e.g., ["Monday", "Friday"])'),
});

export const findBestTimeSchema = z.object({
  duration: z.number().describe('Duration in minutes'),
  preferMorning: z.boolean().optional().describe('Prefer morning slots'),
  preferAfternoon: z.boolean().optional().describe('Prefer afternoon slots'),
  meetingType: z
    .enum(['oneOnOne', 'teamMeeting', 'clientCall', 'standup', 'general'])
    .optional()
    .describe('Type of meeting for better time optimization'),
});

export const findRecoveryOpportunitiesSchema = z.object({
  minDurationMinutes: z
    .number()
    .optional()
    .describe('Minimum slot duration in minutes (default 60)'),
});

export const blockRecoveryTimeSchema = z.object({
  durationMinutes: z
    .number()
    .describe('How long the recovery block should be (in minutes, e.g. 60 for 1 hour)'),
  title: z.string().optional().describe('Custom title for the block (default: "🧘 Recovery Time")'),
  startTime: z
    .string()
    .optional()
    .describe(
      'When to start the recovery block (ISO format or natural time like "2pm tomorrow"). If not specified, will find the next available slot.'
    ),
});
