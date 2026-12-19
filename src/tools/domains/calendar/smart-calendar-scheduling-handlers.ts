/**
 * Conflict checking, smart rescheduling, and energy-aware best-time handlers
 * for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-scheduling-handlers
 */

import { getCalendarLoadFactors } from '../../../services/calendar/calendar-load-service.js';
import { findFreeTimeSlots, getEventsForWeek } from '../../../services/calendar/index.js';
import { parseNaturalDate } from '../../../services/calendar/natural-date-parser.js';
import {
  analyzeConflicts,
  findBestTimeFor,
} from '../../../services/calendar/proactive-calendar.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext } from '../../registry/types.js';

const log = getLogger();

export async function executeCheckConflicts(
  ctx: ToolContext,
  params: { time: string; duration?: number; eventTitle?: string }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to check your calendar.';
  }

  const parsed = parseNaturalDate(params.time);
  if (!parsed) {
    return `I couldn't understand "${params.time}". Could you try something like "tomorrow at 2pm"?`;
  }

  const duration = params.duration || 60;
  const endTime = new Date(parsed.date.getTime() + duration * 60 * 1000);
  const analysis = await analyzeConflicts(userId, parsed.date, endTime, params.eventTitle);

  if (!analysis.hasConflict) {
    const time = parsed.date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${time} looks good. No conflicts there.`;
  }

  let response = `${analysis.description}. `;
  if (analysis.suggestions.length > 0) {
    response += 'Here are some alternatives: ';
    response += analysis.suggestions
      .map((s) => s.description)
      .slice(0, 3)
      .join(', ');
  }

  log.info({ userId, hasConflict: true }, 'Checked for conflicts');
  return response;
}

function scoreRescheduleSlot(
  slot: { start: Date; end: Date },
  duration: number,
  now: Date,
  params: {
    preferredTimeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any';
    avoidDays?: string[];
  },
  loadFactors: { lightestDayThisWeek?: string | null; heaviestDayThisWeek?: string | null }
): number {
  let score = 50;
  const slotDay = slot.start.toLocaleDateString('en-US', { weekday: 'long' });
  const slotHour = slot.start.getHours();

  if (params.avoidDays?.includes(slotDay)) score -= 100;
  if (params.preferredTimeOfDay === 'morning' && slotHour >= 9 && slotHour < 12) score += 20;
  else if (params.preferredTimeOfDay === 'afternoon' && slotHour >= 12 && slotHour < 17) {
    score += 20;
  } else if (params.preferredTimeOfDay === 'evening' && slotHour >= 17) score += 20;

  if (loadFactors.lightestDayThisWeek === slotDay) score += 15;
  if (loadFactors.heaviestDayThisWeek === slotDay) score -= 10;

  const slotDuration = (slot.end.getTime() - slot.start.getTime()) / 60000;
  if (slotDuration > duration + 30) score += 10;

  const daysOut = Math.floor((slot.start.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  score -= daysOut * 2;
  return score;
}

export async function executeSmartReschedule(
  userId: string,
  params: {
    eventIdOrTitle: string;
    reason?: string;
    preferredTimeOfDay?: 'morning' | 'afternoon' | 'evening' | 'any';
    preferSameWeek?: boolean;
    avoidDays?: string[];
  }
): Promise<string> {
  const weekEvents = await getEventsForWeek(userId, new Date());
  const event = weekEvents.find(
    (e) =>
      e.id === params.eventIdOrTitle ||
      e.title.toLowerCase().includes(params.eventIdOrTitle.toLowerCase())
  );
  if (!event) {
    return `I couldn't find an event matching "${params.eventIdOrTitle}". Could you be more specific about which meeting you want to reschedule?`;
  }

  const duration = Math.round((event.endTime.getTime() - event.startTime.getTime()) / 60000);
  const loadFactors = await getCalendarLoadFactors(userId);
  const now = new Date();
  const daysToSearch = params.preferSameWeek ? 5 : 14;
  const freeSlots: Array<{ start: Date; end: Date }> = [];

  for (let dayOffset = 0; dayOffset < daysToSearch && freeSlots.length < 10; dayOffset++) {
    const checkDate = new Date(now);
    checkDate.setDate(checkDate.getDate() + dayOffset);
    const daySlots = await findFreeTimeSlots(userId, checkDate, {
      minDurationMinutes: duration,
      workDayOnly: true,
    });
    for (const slot of daySlots) {
      if (slot.durationMinutes >= duration) {
        freeSlots.push({ start: slot.start, end: slot.end });
      }
    }
  }

  if (freeSlots.length === 0) {
    return `Your calendar is quite full. I couldn't find a ${duration}-minute slot in the next ${params.preferSameWeek ? 'week' : 'two weeks'}. Would you like me to look further out, or should we consider shortening the meeting?`;
  }

  const scoredSlots = freeSlots
    .map((slot) => ({
      slot,
      score: scoreRescheduleSlot(slot, duration, now, params, loadFactors),
    }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scoredSlots.length === 0) {
    return "With your preferences, I couldn't find a good slot. Would you like me to suggest times without those constraints?";
  }

  const topSlots = scoredSlots.slice(0, 3);
  const originalTime = event.startTime.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  let response = `**Reschedule options for "${event.title}"** (currently ${originalTime}):\n\n`;
  topSlots.forEach((scored, i) => {
    const { slot } = scored;
    const dayName = slot.start.toLocaleDateString('en-US', { weekday: 'long' });
    const date = slot.start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const time = slot.start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    let reason = '';
    if (loadFactors.lightestDayThisWeek === dayName) reason = ' (your lightest day)';
    else if (dayName === 'Friday' && params.preferSameWeek) reason = ' (end of week)';
    response += `${i + 1}. **${dayName}, ${date} at ${time}**${reason}\n`;
  });

  response += "\nJust say which option you'd like, or tell me a different preference!";
  log.info(
    { userId, eventId: event.id, optionsFound: topSlots.length },
    'Smart reschedule options generated'
  );
  return response;
}

export async function executeFindBestTime(
  ctx: ToolContext,
  params: {
    duration: number;
    preferMorning?: boolean;
    preferAfternoon?: boolean;
    meetingType?: 'oneOnOne' | 'teamMeeting' | 'clientCall' | 'standup' | 'general';
  }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to find times for you.';
  }

  const suggestions = await findBestTimeFor(userId, params.duration, {
    preferMorning: params.preferMorning,
    preferAfternoon: params.preferAfternoon,
    meetingType: params.meetingType,
  });

  if (suggestions.length === 0) {
    return "I couldn't find any good times in the next few days. Your calendar looks pretty full.";
  }

  let response = 'Here are the best times I found based on your patterns:\n';
  for (const suggestion of suggestions.slice(0, 3)) {
    const time = suggestion.time.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    const date = suggestion.time.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
    response += `- ${date} at ${time} (${suggestion.reasoning})\n`;
  }

  response += '\nWould any of these work for you?';
  log.info(
    { userId, suggestionCount: suggestions.length },
    'Found best times with energy awareness'
  );
  return response;
}
