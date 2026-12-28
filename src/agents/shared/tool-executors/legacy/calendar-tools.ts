/**
 * Legacy fallback calendar & scheduling tools.
 *
 * @module agents/shared/tool-executors/legacy/calendar-tools
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { gatedCalendarCreate } from '../../../../services/actions/index.js';
import {
  findFreeTimeSlots,
  getEventsForDay,
  isConnected,
} from '../../../../services/calendar/calendar-service.js';
import type { ToolExecutionContext } from '../types.js';
import { handled, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

async function scheduleEvent(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const title = args.title as string;
  const when = (args.when || args.date || args.time) as string;
  const duration = (args.duration as number) || 60;
  const location = args.location as string;
  const description = args.description as string;

  if (!ctx.userId) {
    return 'I need to know who you are to schedule events. Try saying your name first.';
  }
  log.info({ titleLength: title?.length, duration, userId: ctx.userId }, '📅 Scheduling event');
  if (!title) return 'What would you like to schedule?';
  if (!when) return `When would you like to schedule "${title}"?`;

  try {
    const { parseNaturalDate, isValidForScheduling, suggestClarification } =
      await import('../../../../services/calendar/natural-date-parser.js');
    if (!(await isConnected(ctx.userId))) {
      return `I'd love to schedule "${title}" for ${when}, but your calendar isn't connected yet. You can connect it in settings.`;
    }
    const parsed = parseNaturalDate(when);
    if (!parsed) {
      return `I'm not sure when "${when}" is. Could you be more specific? Try something like "tomorrow at 3pm" or "next Tuesday morning".`;
    }
    const validation = isValidForScheduling(parsed.date);
    if (!validation.valid) {
      return validation.reason || "That time doesn't work. When else works for you?";
    }
    if (parsed.ambiguous) {
      const clarification = suggestClarification(parsed);
      if (clarification) log.info({ parsed, clarification }, '📅 Time is ambiguous, confirming');
    }
    const endTime = new Date(parsed.date.getTime() + duration * 60 * 1000);
    const event = await gatedCalendarCreate(ctx.userId, {
      title,
      startTime: parsed.date,
      endTime,
      location,
      description,
    });
    if (event) {
      const timeStr = parsed.date.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      });
      const dateStr = parsed.date.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      });
      return `I've scheduled "${title}" for ${timeStr} on ${dateStr}.`;
    }
    return `I ran into an issue scheduling "${title}". Want me to try again?`;
  } catch (err) {
    log.error({ error: String(err) }, '📅 Calendar scheduling failed');
    return `I couldn't schedule that right now. ${String(err)}`;
  }
}

async function getSchedule(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const dateArg = (args.date || args.when) as string;
  if (!ctx.userId) return 'I need to know who you are to check your schedule.';

  log.info({ dateArg, userId: ctx.userId }, '📅 Getting schedule via voice');
  try {
    const { parseNaturalDate } =
      await import('../../../../services/calendar/natural-date-parser.js');
    if (!(await isConnected(ctx.userId))) {
      const { ferniScheduleReply } = await import('../../../../services/calendar/ferni-list.js');
      return (
        (await ferniScheduleReply(ctx.userId, dateArg)) ??
        "Your calendar isn't connected yet. You can connect it in settings to see your schedule."
      );
    }
    let targetDate = new Date();
    let dateLabel = 'today';
    if (dateArg) {
      const parsed = parseNaturalDate(dateArg);
      if (parsed) {
        targetDate = parsed.date;
        dateLabel = parsed.interpretation;
      }
    }
    const events = await getEventsForDay(ctx.userId, targetDate);
    if (!events || events.length === 0) {
      return `You have nothing scheduled ${dateLabel}. That's some nice free time!`;
    }
    const eventList = events
      .map((e) => {
        const time = new Date(e.startTime).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        });
        return `${time}: ${e.title}`;
      })
      .join('. ');
    return `${dateLabel} you have ${events.length} thing${events.length > 1 ? 's' : ''}. ${eventList}.`;
  } catch (err) {
    log.error({ error: String(err) }, '📅 Failed to get schedule');
    return "I couldn't check your calendar right now. Try again in a moment?";
  }
}

async function getWhatsNext(ctx: ToolExecutionContext): Promise<string> {
  if (!ctx.userId) return 'I need to know who you are to check your next meeting.';
  log.info({ userId: ctx.userId }, '📅 Checking next meeting via voice');
  try {
    const { getAmbientCalendarContext } =
      await import('../../../../services/calendar/ambient-calendar-awareness.js');
    const ambient = await getAmbientCalendarContext(ctx.userId);
    if (!ambient.isCalendarConnected) {
      return "Your calendar isn't connected. Connect it in settings to see upcoming meetings.";
    }
    if (ambient.currentlyInMeeting && ambient.currentMeeting) {
      const minutesLeft = Math.max(
        0,
        Math.round((new Date(ambient.currentMeeting.endTime).getTime() - Date.now()) / 60000)
      );
      return `You're currently in "${ambient.currentMeeting.title}". About ${minutesLeft} minutes left.`;
    }
    if (ambient.nextMeeting.event && ambient.nextMeeting.minutesUntil !== null) {
      const next = ambient.nextMeeting;
      const time = new Date(next.event!.startTime).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      });
      if (next.minutesUntil! <= 5) {
        return `"${next.event!.title}" starts in just ${next.minutesUntil} minutes at ${time}!`;
      }
      if (next.minutesUntil! <= 60) {
        return `"${next.event!.title}" is coming up in ${next.minutesUntil} minutes at ${time}.`;
      }
      const hours = Math.floor(next.minutesUntil! / 60);
      return `Your next thing is "${next.event!.title}" in about ${hours} hour${hours > 1 ? 's' : ''} at ${time}.`;
    }
    return "You don't have any more meetings today. Nice!";
  } catch (err) {
    log.error({ error: String(err) }, '📅 Failed to check next meeting');
    return "I couldn't check your upcoming meetings right now.";
  }
}

async function findFreeTime(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const duration = (args.duration as number) || 30;
  const dateArg = (args.date || args.when) as string;
  if (!ctx.userId) return 'I need to know who you are to check your free time.';

  log.info({ duration, dateArg, userId: ctx.userId }, '📅 Finding free time via voice');
  try {
    const { parseNaturalDate } =
      await import('../../../../services/calendar/natural-date-parser.js');
    if (!(await isConnected(ctx.userId))) {
      return "I'd need access to your calendar to find free time. Connect it in settings.";
    }
    let targetDate = new Date();
    if (dateArg) {
      const parsed = parseNaturalDate(dateArg);
      if (parsed) targetDate = parsed.date;
    }
    const slots = await findFreeTimeSlots(ctx.userId, targetDate, { minDurationMinutes: duration });
    if (!slots || slots.length === 0) {
      return `I couldn't find ${duration} free minutes today. Want me to check tomorrow?`;
    }
    const topSlots = slots
      .slice(0, 3)
      .map((s: { start: Date; end: Date; durationMinutes: number }) => {
        const time = new Date(s.start).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        });
        return `${time} for ${s.durationMinutes} minutes`;
      });
    return `I found some free time: ${topSlots.join(', or ')}.`;
  } catch (err) {
    log.error({ error: String(err) }, '📅 Failed to find free time');
    return 'I ran into an issue checking your free time.';
  }
}

async function blockFocusTime(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const duration = (args.duration as number) || 60;
  const when = (args.when || args.time) as string;
  if (!ctx.userId) return 'I need to know who you are to block focus time.';

  log.info({ duration, when, userId: ctx.userId }, '📅 Blocking focus time via voice');
  try {
    const { parseNaturalDate } =
      await import('../../../../services/calendar/natural-date-parser.js');
    if (!(await isConnected(ctx.userId))) {
      return 'Connect your calendar in settings to block focus time.';
    }
    let startTime: Date;
    if (when) {
      const parsed = parseNaturalDate(when);
      if (!parsed) return `I'm not sure when "${when}" is. Try "now" or "this afternoon".`;
      startTime = parsed.date;
    } else {
      const slots = await findFreeTimeSlots(ctx.userId, new Date(), {
        minDurationMinutes: duration,
      });
      if (!slots || slots.length === 0) {
        return `I couldn't find ${duration} minutes free. When would you like to block time?`;
      }
      startTime = new Date(slots[0].start);
    }
    const endTime = new Date(startTime.getTime() + duration * 60 * 1000);
    const event = await gatedCalendarCreate(ctx.userId, {
      title: '🎯 Focus Time',
      startTime,
      endTime,
      description: 'Protected focus time - no interruptions!',
    });
    if (event) {
      const timeStr = startTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      return `I've blocked ${duration} minutes of focus time starting at ${timeStr}. Protect that time!`;
    }
    return "I couldn't block that time. Want me to try a different slot?";
  } catch (err) {
    log.error({ error: String(err) }, '📅 Failed to block focus time');
    return 'I ran into an issue blocking your focus time.';
  }
}

export async function handleLegacyCalendarTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<LegacyDispatchResult> {
  if (fnLower === 'scheduleevent' || fnLower === 'createappointment' || fnLower === 'createevent') {
    return handled(await scheduleEvent(args, ctx));
  }
  if (fnLower === 'getschedule' || fnLower === 'whatsmyschedule' || fnLower === 'todaysschedule') {
    return handled(await getSchedule(args, ctx));
  }
  if (fnLower === 'whatsnext' || fnLower === 'nextmeeting' || fnLower === 'nextappointment') {
    return handled(await getWhatsNext(ctx));
  }
  if (fnLower === 'findfreetime' || fnLower === 'whenamifree' || fnLower === 'freetime') {
    return handled(await findFreeTime(args, ctx));
  }
  if (fnLower === 'blockfocustime' || fnLower === 'schedulefocustime') {
    return handled(await blockFocusTime(args, ctx));
  }
  if (fnLower === 'manageappointment') {
    const action = args.action as string;
    log.info({ action }, '📅 Appointment management requested');
    return handled(`What would you like to ${action || 'do'} with your appointment?`);
  }
  if (fnLower === 'getcalendartoday') {
    log.info({ userId: ctx.userId }, "📅 Getting today's calendar");
    return handled(await getSchedule({ date: 'today' }, ctx));
  }
  if (fnLower === 'createcalendarevent') {
    const { title, startTime, date, duration } = args as {
      title?: string;
      startTime?: string;
      date?: string;
      duration?: number;
    };
    log.info({ hasTitle: !!title, hasDate: !!(startTime || date) }, '📅 Creating event via alias');
    return handled(
      await scheduleEvent({ title, when: startTime || date, duration: duration || 30 }, ctx)
    );
  }
  return null;
}
