/**
 * Availability, daily briefing, issue detection, and natural-language scheduling
 * handlers for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-availability-handlers
 */

import {
  detectCalendarAlerts,
  generateDailyBriefing,
  suggestMeetingTimes,
} from '../../../services/calendar/calendar-intelligence.js';
import { parseEventRequest } from '../../../services/calendar/event-confirmation.js';
import { findFreeTimeSlots, isTimeSlotAvailable } from '../../../services/calendar/index.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext } from '../../registry/types.js';

const log = getLogger();

export async function executeFindFreeTime(
  ctx: ToolContext,
  params: { date?: string; minDurationMinutes?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your availability.';
  }

  let checkDate = new Date();
  if (params.date) {
    const [year, month, day] = params.date.split('-').map(Number);
    checkDate = new Date(year, month - 1, day);
  }

  const slots = await findFreeTimeSlots(userId, checkDate, {
    minDurationMinutes: params.minDurationMinutes || 30,
    workDayOnly: true,
  });

  if (slots.length === 0) {
    const dayName = checkDate.toLocaleDateString('en-US', { weekday: 'long' });
    return `${dayName} is fully booked. No gaps long enough for what you need.`;
  }

  const dayName = checkDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  let response = `On ${dayName}, you have ${slots.length} free slot${slots.length !== 1 ? 's' : ''}: `;
  const slotDescriptions = slots.map((slot) => {
    const start = slot.start.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const end = slot.end.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    return `${start} to ${end} (${slot.durationMinutes} minutes)`;
  });

  response += slotDescriptions.join(', ');
  log.info({ userId, slotsFound: slots.length }, 'Found free time slots');
  return response;
}

export async function executeCheckAvailability(
  ctx: ToolContext,
  params: { date: string; startTime: string; durationMinutes?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your availability.';
  }

  const [year, month, day] = params.date.split('-').map(Number);
  const [hour, minute] = params.startTime.split(':').map(Number);
  const durationMinutes = params.durationMinutes || 60;

  const startTime = new Date(year, month - 1, day, hour, minute);
  const endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);
  const available = await isTimeSlotAvailable(userId, startTime, endTime);

  const formattedTime = startTime.toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  return available
    ? `Yes, ${formattedTime} is free. Want me to schedule something?`
    : `No, you have something at ${formattedTime}. Want me to find the next available slot?`;
}

export async function executeGetDailyBriefing(
  ctx: ToolContext,
  params: { date?: string }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to brief you on your day.';
  }

  let date = new Date();
  if (params.date) {
    const [year, month, day] = params.date.split('-').map(Number);
    date = new Date(year, month - 1, day);
  }

  const briefing = await generateDailyBriefing(userId, date);
  let response = `${briefing.summary} `;

  if (briefing.firstMeeting) {
    const time = briefing.firstMeeting.startTime.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    response += `First up: ${briefing.firstMeeting.title} at ${time}. `;
  }

  if (briefing.alerts.length > 0) {
    const concerns = briefing.alerts.filter(
      (a) => a.severity === 'concern' || a.severity === 'warning'
    );
    if (concerns.length > 0) {
      response += `Heads up: ${concerns.map((a) => a.message).join(' ')}`;
    }
  }

  if (briefing.suggestions.length > 0) {
    response += ` ${briefing.suggestions.join(' ')}`;
  }

  log.info({ userId, alertCount: briefing.alerts.length }, 'Generated daily briefing');
  return response;
}

export async function executeSuggestMeetingTime(
  ctx: ToolContext,
  params: { durationMinutes: number; preferMorning?: boolean; preferAfternoon?: boolean }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to suggest meeting times.';
  }

  const suggestions = await suggestMeetingTimes(userId, {
    durationMinutes: params.durationMinutes,
    preferMorning: params.preferMorning,
    preferAfternoon: params.preferAfternoon,
    withinDays: 7,
  });

  if (suggestions.length === 0) {
    return `Couldn't find a ${params.durationMinutes}-minute slot in the next week. Your calendar is quite full.`;
  }

  let response = `Here are my top suggestions for a ${params.durationMinutes}-minute meeting: `;
  response += suggestions
    .slice(0, 3)
    .map((s, i) => {
      const time = s.slot.start.toLocaleString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      const reason = s.reason ? ` (${s.reason})` : '';
      return `${i + 1}. ${time}${reason}`;
    })
    .join('. ');

  if (suggestions[0].considerations.length > 0) {
    response += `. Note: ${suggestions[0].considerations.join(', ')}`;
  }

  log.info({ userId, suggestionsCount: suggestions.length }, 'Generated meeting suggestions');
  return response;
}

export async function executeDetectCalendarIssues(
  ctx: ToolContext,
  params: { daysToCheck?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your calendar.';
  }

  const daysToCheck = params.daysToCheck || 7;
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + daysToCheck);

  const alerts = await detectCalendarAlerts(userId, { start: new Date(), end: endDate });
  if (alerts.length === 0) {
    return `Looking good. No scheduling issues in the next ${daysToCheck} days.`;
  }

  const concerns = alerts.filter((a) => a.severity === 'concern');
  const warnings = alerts.filter((a) => a.severity === 'warning');

  let response = '';
  if (concerns.length > 0) {
    response += `I spotted ${concerns.length} concern${concerns.length !== 1 ? 's' : ''}: `;
    response += concerns.map((c) => c.message).join(' ');
  }
  if (warnings.length > 0) {
    if (response) response += ' Also, ';
    response += `${warnings.length} warning${warnings.length !== 1 ? 's' : ''}: `;
    response += warnings.map((w) => w.message).join(' ');
  }

  const suggestionsSet = new Set(alerts.filter((a) => a.suggestion).map((a) => a.suggestion));
  if (suggestionsSet.size > 0) {
    response += ` Suggestions: ${Array.from(suggestionsSet).join(' ')}`;
  }

  log.info({ userId, alertCount: alerts.length }, 'Detected calendar issues');
  return response;
}

export async function executeScheduleEventNatural(
  ctx: ToolContext,
  params: { request: string; duration?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to schedule events.';
  }

  const result = await parseEventRequest(userId, params.request, params.duration);
  if (!result.success) {
    return result.clarificationPrompt || "I couldn't understand that. Could you try again?";
  }
  if (result.needsClarification) {
    log.info({ userId, pendingId: result.pendingEvent?.id }, 'Event needs clarification');
    return result.clarificationPrompt || 'Could you clarify the details?';
  }
  if (result.hasConflict) {
    log.info({ userId, conflict: result.conflictDescription }, 'Event has conflict');
    return result.clarificationPrompt || 'That time has a conflict. When else would work?';
  }
  if (result.readyToConfirm) {
    return result.confirmationPrompt || 'Ready to schedule. Should I go ahead?';
  }
  return 'Something went wrong. Could you try again?';
}
