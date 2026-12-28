/**
 * Pre-meeting briefing, post-meeting follow-up, and meeting outcome handlers
 * for Smart Calendar Tools.
 *
 * @module tools/domains/calendar/smart-calendar-meeting-handlers
 */

import { getEventsForDay } from '../../../services/calendar/index.js';
import {
  enrichPreMeetingBriefing,
  recordMeetingInteraction,
  type EnrichedBriefing,
} from '../../../services/calendar/meeting-memory-service.js';
import {
  getPostMeetingFollowUps,
  getUpcomingBriefings,
} from '../../../services/calendar/proactive-calendar.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext } from '../../registry/types.js';

const log = getLogger();

export async function executeGetPreMeetingBriefing(
  ctx: ToolContext,
  params: { windowMinutes?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to get your briefings.';
  }

  const briefings = await getUpcomingBriefings(userId, params.windowMinutes || 60);
  if (briefings.length === 0) {
    return "No meetings coming up in the next hour. You're all clear.";
  }

  const nextBriefing = briefings[0];
  let enrichedBriefing: EnrichedBriefing | null = null;
  try {
    const events = await getEventsForDay(userId, new Date());
    const fullEvent = events.find((e) => e.id === nextBriefing.eventId);
    if (fullEvent) {
      enrichedBriefing = await enrichPreMeetingBriefing(userId, fullEvent);
    }
  } catch (e) {
    log.warn({ error: String(e), userId }, 'Failed to enrich briefing with memory');
  }

  let response = `**${nextBriefing.eventTitle}** in ${enrichedBriefing?.minutesUntil || nextBriefing.minutesUntil} minutes\n\n`;
  if (enrichedBriefing?.priority === 'high') {
    response += `⚠️ **High priority:** ${enrichedBriefing.priorityReason}\n\n`;
  }

  if (nextBriefing.briefing.prepTips.length > 0) {
    response += '**Quick prep:**\n';
    response += nextBriefing.briefing.prepTips.map((tip) => `- ${tip}`).join('\n');
    response += '\n\n';
  }

  if (enrichedBriefing?.relationshipContext && enrichedBriefing.relationshipContext.length > 0) {
    response += "**Who you're meeting:**\n";
    for (const relCtx of enrichedBriefing.relationshipContext.slice(0, 3)) {
      const name = relCtx.displayName || relCtx.attendeeEmail.split('@')[0];
      let personNote = `- **${name}**`;
      personNote += relCtx.lastInteraction
        ? ` (last met ${relCtx.patterns.lastMeetingDaysAgo} days ago)`
        : ' (first meeting!)';
      if (relCtx.relationship.sentiment !== 'unknown') {
        personNote += ` — ${relCtx.relationship.sentiment} relationship`;
      }
      response += `${personNote}\n`;
    }
    response += '\n';
  }

  if (enrichedBriefing?.pastTopics && enrichedBriefing.pastTopics.length > 0) {
    response += '**Topics from last time:**\n';
    response += `${enrichedBriefing.pastTopics
      .slice(0, 3)
      .map((t) => `- ${t}`)
      .join('\n')}\n\n`;
  }

  if (enrichedBriefing?.openCommitments && enrichedBriefing.openCommitments.length > 0) {
    response += '**Open items to follow up:**\n';
    response += `${enrichedBriefing.openCommitments
      .slice(0, 3)
      .map((c) => `- ${c}`)
      .join('\n')}\n\n`;
  }

  if (enrichedBriefing?.suggestedAgendaItems && enrichedBriefing.suggestedAgendaItems.length > 0) {
    response += '**Suggested talking points:**\n';
    response += `${enrichedBriefing.suggestedAgendaItems
      .slice(0, 3)
      .map((i) => `- ${i}`)
      .join('\n')}\n`;
  }

  if (briefings.length > 1) {
    response += `\n📅 You also have ${briefings.length - 1} more meeting${briefings.length > 2 ? 's' : ''} coming up.`;
  }

  log.info(
    { userId, briefingCount: briefings.length, enriched: !!enrichedBriefing },
    'Delivered enriched pre-meeting briefing'
  );
  return response;
}

export async function executeGetPostMeetingFollowUp(
  ctx: ToolContext,
  params: { windowMinutes?: number }
): Promise<string> {
  const { userId } = ctx;
  if (!userId) {
    return 'I need to know who you are to help with follow-ups.';
  }

  const followUps = await getPostMeetingFollowUps(userId, params.windowMinutes || 30);
  if (followUps.length === 0) {
    return "I don't see any meetings that just ended. Did you have one I should know about?";
  }

  const followUp = followUps[0];
  let response = `How did "${followUp.eventTitle}" go?\n\n`;
  if (followUp.prompts.length > 0) {
    response += followUp.prompts.join('\n');
  }
  if (followUp.suggestedActions.length > 0) {
    response += '\n\nYou might want to:\n';
    response += followUp.suggestedActions.map((a) => `- ${a}`).join('\n');
  }

  log.info({ userId, eventId: followUp.eventId }, 'Delivered post-meeting follow-up');
  return response;
}

export async function executeRecordMeetingOutcome(
  userId: string,
  params: {
    meetingTitle: string;
    attendeeEmail: string;
    attendeeName?: string;
    topics: string[];
    commitmentsMade?: string[];
    commitmentsByThem?: string[];
  }
): Promise<string> {
  await recordMeetingInteraction(userId, {
    personEmail: params.attendeeEmail,
    personName: params.attendeeName,
    topics: params.topics,
    commitmentsMade: params.commitmentsMade || [],
    commitmentsByThem: params.commitmentsByThem,
    meetingTitle: params.meetingTitle,
  });

  let response = `Got it! I've recorded your meeting with ${params.attendeeName || params.attendeeEmail}.\n\n`;
  response += `**Topics:** ${params.topics.join(', ')}\n`;

  if (params.commitmentsMade && params.commitmentsMade.length > 0) {
    response += '\n**You committed to:**\n';
    response += params.commitmentsMade.map((c) => `- ${c}`).join('\n');
  }
  if (params.commitmentsByThem && params.commitmentsByThem.length > 0) {
    response += '\n**They committed to:**\n';
    response += params.commitmentsByThem.map((c) => `- ${c}`).join('\n');
  }

  response += "\n\n💡 I'll remember this for next time you meet with them!";
  log.info(
    { userId, hasAttendee: !!params.attendeeEmail, topicCount: params.topics.length },
    'Recorded meeting outcome'
  );
  return response;
}
