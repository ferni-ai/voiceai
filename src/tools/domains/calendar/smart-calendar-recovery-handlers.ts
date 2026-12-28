/**
 * Recovery protection and calendar load summary handlers for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-recovery-handlers
 */

import { getCalendarLoadFactors } from '../../../services/calendar/calendar-load-service.js';
import { createEvent, type CreateEventInput } from '../../../services/calendar/index.js';
import {
  detectRecoveryNeeds,
  findRecoveryOpportunities,
} from '../../../services/calendar/recovery-protection.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext } from '../../registry/types.js';

const log = getLogger();

export async function executeDetectRecoveryNeeds(ctx: ToolContext): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to assess your schedule.';
  }

  const [needs, load] = await Promise.all([
    detectRecoveryNeeds(userId),
    getCalendarLoadFactors(userId),
  ]);

  if (needs.length === 0) {
    return `Your calendar looks manageable right now. You've had about ${Math.round(load.weeklyMeetingHours)} hours of meetings this week with ${Math.round(load.weeklyFocusTimeRatio * 100)}% focus time available.`;
  }

  let response = "I've been looking at your calendar, and I want to share some observations:\n\n";
  const immediateUrgency = needs.filter((n) => n.urgency === 'immediate');
  const otherUrgency = needs.filter((n) => n.urgency !== 'immediate');

  if (immediateUrgency.length > 0) {
    response += '⚠️ **Needs attention:**\n';
    immediateUrgency.forEach((need) => {
      response += `• ${need.reason}\n  → ${need.suggestedAction.description}\n`;
    });
  }
  if (otherUrgency.length > 0) {
    response += '\n💡 **Worth considering:**\n';
    otherUrgency.forEach((need) => {
      response += `• ${need.reason}: ${need.suggestedAction.description}\n`;
    });
  }

  response +=
    '\n\nWould you like me to find some time slots for recovery, or help you decline any non-essential meetings?';
  log.info(
    { userId, needsCount: needs.length, immediateUrgency: immediateUrgency.length },
    'Recovery needs detected'
  );
  return response;
}

export async function executeFindRecoveryOpportunities(
  ctx: ToolContext,
  params: { minDurationMinutes?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to find recovery time for you.';
  }

  const opportunities = await findRecoveryOpportunities(userId, params.minDurationMinutes || 60);
  if (opportunities.length === 0) {
    return "Your calendar is quite packed. I couldn't find significant open slots in the next few days. Would you like me to help you reschedule some meetings to create space?";
  }

  let response = 'Here are the best opportunities for recovery time:\n\n';
  const excellent = opportunities.filter((o) => o.quality === 'excellent').slice(0, 2);
  const good = opportunities.filter((o) => o.quality === 'good').slice(0, 2);

  const formatSlot = (opp: (typeof opportunities)[number]): string => {
    const startTime = opp.slot.start.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    const endTime = opp.slot.end.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `• ${opp.day}: ${startTime} - ${endTime} (${opp.slot.durationMinutes} min)\n`;
  };

  if (excellent.length > 0) {
    response += '🌟 **Excellent slots:**\n';
    excellent.forEach((opp) => {
      response += formatSlot(opp);
    });
  }
  if (good.length > 0) {
    response += '\n✨ **Good slots:**\n';
    good.forEach((opp) => {
      response += formatSlot(opp);
    });
  }

  response += '\nWould you like me to block any of these for you?';
  log.info({ userId, opportunityCount: opportunities.length }, 'Recovery opportunities found');
  return response;
}

export async function executeBlockRecoveryTime(
  ctx: ToolContext,
  params: { durationMinutes: number; title?: string; startTime?: string }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to block time for you.';
  }

  const title = params.title || '🧘 Recovery Time';
  let blockStart: Date;

  if (params.startTime) {
    blockStart = new Date(params.startTime);
    if (isNaN(blockStart.getTime())) {
      return "I couldn't understand that time. Could you give me a specific time like '2pm tomorrow' or a date?";
    }
  } else {
    const opportunities = await findRecoveryOpportunities(userId, params.durationMinutes);
    if (opportunities.length === 0) {
      return "I couldn't find a suitable slot to block recovery time. Your calendar is quite full. Would you like me to help you reschedule something to make space?";
    }
    blockStart = opportunities[0].slot.start;
  }

  const eventInput: CreateEventInput = {
    title,
    description: 'Time blocked for rest, deep work, or personal recovery. Protected by Ferni.',
    startTime: blockStart,
    durationMinutes: params.durationMinutes,
  };

  const createdEvent = await createEvent(userId, eventInput);
  if (!createdEvent) {
    return "I couldn't create the recovery block. Would you like me to try a different time?";
  }

  const date = createdEvent.startTime.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const startTimeStr = createdEvent.startTime.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  const endTimeStr = createdEvent.endTime.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  log.info({ userId, eventId: createdEvent.id }, 'Recovery time blocked');
  return `Done! I've blocked "${title}" on ${date} from ${startTimeStr} to ${endTimeStr}.\n\nThis time is now protected on your calendar. Take care of yourself! 💚`;
}

export async function executeGetCalendarLoadSummary(ctx: ToolContext): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to analyze your calendar.';
  }

  const load = await getCalendarLoadFactors(userId);
  let response = "Here's a look at your calendar patterns this week:\n\n";
  response += `📊 **Meeting Load:** ${Math.round(load.weeklyMeetingHours)} hours of meetings\n`;

  const focusPercent = Math.round(load.weeklyFocusTimeRatio * 100);
  if (focusPercent < 20) {
    response += `⚠️ **Focus Time:** Only ${focusPercent}% available (that's quite low)\n`;
  } else if (focusPercent < 40) {
    response += `💡 **Focus Time:** ${focusPercent}% available (could use more)\n`;
  } else {
    response += `✅ **Focus Time:** ${focusPercent}% available (healthy amount)\n`;
  }

  const backToBackPercent = Math.round(load.weeklyBackToBackPercentage);
  if (backToBackPercent > 50) {
    response += `⚠️ **Back-to-Back:** ${backToBackPercent}% of meetings are consecutive\n`;
  } else if (backToBackPercent > 30) {
    response += `💡 **Back-to-Back:** ${backToBackPercent}% of meetings are consecutive\n`;
  } else {
    response += `✅ **Back-to-Back:** Only ${backToBackPercent}% back-to-back meetings\n`;
  }

  if (load.heaviestDayThisWeek) response += `\n📅 **Busiest Day:** ${load.heaviestDayThisWeek}`;
  if (load.lightestDayThisWeek) response += `\n📅 **Lightest Day:** ${load.lightestDayThisWeek}`;

  if (load.consecutiveMeetingStreak >= 180) {
    const streakHours = Math.round(load.consecutiveMeetingStreak / 60);
    response += `\n⚠️ **Meeting Marathon Alert:** ${streakHours}+ hours of back-to-back meetings today`;
  }
  if (load.consecutiveOverloadedDays >= 2) {
    response += `\n⚠️ **Overload Alert:** ${load.consecutiveOverloadedDays} consecutive heavy days`;
  }
  if (load.meetingHoursTrend === 'increasing' && load.weekOverWeekChange > 20) {
    response += `\n📈 **Trend:** Meeting hours up ${Math.round(load.weekOverWeekChange)}% vs last week`;
  } else if (load.meetingHoursTrend === 'decreasing' && load.weekOverWeekChange < -20) {
    response += `\n📉 **Trend:** Meeting hours down ${Math.abs(Math.round(load.weekOverWeekChange))}% vs last week (nice!)`;
  }

  log.info(
    { userId, weeklyMeetingHours: load.weeklyMeetingHours },
    'Calendar load summary generated'
  );
  return response;
}
