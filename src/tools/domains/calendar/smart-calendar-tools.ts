/**
 * Smart Calendar Tools
 *
 * LLM-callable tools for advanced calendar management.
 * Schemas live in `smart-calendar-schemas.ts`; execution logic lives in sibling
 * `smart-calendar-*-handlers.ts` modules.
 */

import { llm } from '@livekit/agents';
// Retained from pre-decomposition calendar tool wiring (covered by calendar unit tests).
import {
  cancelPendingEvent as _cancelPendingEvent,
  clarifyEventTime as _clarifyEventTime,
  confirmEvent as _confirmEvent,
  getPendingEvent as _getPendingEvent,
} from '../../../services/calendar/event-confirmation.js';
import {
  autoBlockRecoveryTime as _autoBlockRecoveryTime,
  buildRecoveryContext as _buildRecoveryContext,
} from '../../../services/calendar/recovery-protection.js';
import { getLogger } from '../../../utils/safe-logger.js';
import type { ToolContext, ToolDefinition } from '../../registry/types.js';
import {
  executeCheckAvailability,
  executeDetectCalendarIssues,
  executeFindFreeTime,
  executeGetDailyBriefing,
  executeScheduleEventNatural,
  executeSuggestMeetingTime,
} from './smart-calendar-availability-handlers.js';
import {
  executeCreateCalendarEvent,
  executeDeleteCalendarEvent,
  executeGetCalendarToday,
  executeGetCalendarWeek,
  executeUpdateCalendarEvent,
} from './smart-calendar-crud-handlers.js';
import {
  executeGetPostMeetingFollowUp,
  executeGetPreMeetingBriefing,
  executeRecordMeetingOutcome,
} from './smart-calendar-meeting-handlers.js';
import {
  executeBlockRecoveryTime,
  executeDetectRecoveryNeeds,
  executeFindRecoveryOpportunities,
  executeGetCalendarLoadSummary,
} from './smart-calendar-recovery-handlers.js';
import {
  executeCheckConflicts,
  executeFindBestTime,
  executeSmartReschedule,
} from './smart-calendar-scheduling-handlers.js';
import {
  blockRecoveryTimeSchema,
  checkAvailabilitySchema,
  checkConflictsSchema,
  createCalendarEventSchema,
  dailyBriefingSchema,
  deleteCalendarEventSchema,
  detectCalendarIssuesSchema,
  emptyCalendarSchema,
  findBestTimeSchema,
  findFreeTimeSchema,
  findRecoveryOpportunitiesSchema,
  postMeetingFollowUpSchema,
  preMeetingBriefingSchema,
  recordMeetingOutcomeSchema,
  scheduleEventNaturalSchema,
  smartRescheduleSchema,
  suggestMeetingTimeSchema,
  updateCalendarEventSchema,
} from './smart-calendar-schemas.js';

const log = getLogger();

const getCalendarTodayDef: ToolDefinition = {
  id: 'getCalendarToday',
  name: 'Get Calendar Today',
  description: "View today's calendar events and schedule",
  domain: 'calendar',
  tags: ['calendar', 'schedule', 'today', 'events'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Get today\'s calendar events. Use when user asks "What\'s on my calendar today?" or "What do I have today?"',
      parameters: emptyCalendarSchema,
      execute: async () => executeGetCalendarToday(ctx),
    }),
};

const getCalendarWeekDef: ToolDefinition = {
  id: 'getCalendarWeek',
  name: 'Get Calendar Week',
  description: "View the week's calendar events and schedule overview",
  domain: 'calendar',
  tags: ['calendar', 'schedule', 'week', 'overview'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Get this week\'s calendar overview. Use when user asks "What\'s my week look like?" or "Am I busy this week?"',
      parameters: emptyCalendarSchema,
      execute: async () => executeGetCalendarWeek(ctx),
    }),
};

const createCalendarEventDef: ToolDefinition = {
  id: 'createCalendarEvent',
  name: 'Create Calendar Event',
  description: 'Schedule a new event on the calendar',
  domain: 'calendar',
  tags: ['calendar', 'create', 'schedule', 'event', 'meeting'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Create a new calendar event. Use when user wants to schedule a meeting or add something to their calendar.',
      parameters: createCalendarEventSchema,
      execute: async (params) => executeCreateCalendarEvent(ctx, params),
    }),
};

const updateCalendarEventDef: ToolDefinition = {
  id: 'updateCalendarEvent',
  name: 'Update Calendar Event',
  description: 'Modify an existing calendar event',
  domain: 'calendar',
  tags: ['calendar', 'update', 'modify', 'reschedule'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Update an existing calendar event. Use when user wants to change time, title, or other details of a meeting.',
      parameters: updateCalendarEventSchema,
      execute: async (params) => executeUpdateCalendarEvent(ctx, params),
    }),
};

const deleteCalendarEventDef: ToolDefinition = {
  id: 'deleteCalendarEvent',
  name: 'Delete Calendar Event',
  description: 'Cancel and remove a calendar event',
  domain: 'calendar',
  tags: ['calendar', 'delete', 'cancel', 'remove'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description: 'Delete a calendar event. Use when user wants to cancel a meeting.',
      parameters: deleteCalendarEventSchema,
      execute: async (params) => executeDeleteCalendarEvent(ctx, params),
    }),
};

const findFreeTimeDef: ToolDefinition = {
  id: 'findFreeTime',
  name: 'Find Free Time',
  description: 'Find available time slots on a given day',
  domain: 'calendar',
  tags: ['calendar', 'availability', 'free', 'slots'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Find free time slots. Use when user asks "When am I free?" or "What time slots are available?"',
      parameters: findFreeTimeSchema,
      execute: async (params) => executeFindFreeTime(ctx, params),
    }),
};

const checkAvailabilityDef: ToolDefinition = {
  id: 'checkAvailability',
  name: 'Check Availability',
  description: 'Check if a specific time slot is available',
  domain: 'calendar',
  tags: ['calendar', 'availability', 'check', 'time'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Check if a specific time is free. Use when user asks "Am I free at 2pm?" or "Is Thursday morning available?"',
      parameters: checkAvailabilitySchema,
      execute: async (params) => executeCheckAvailability(ctx, params),
    }),
};

const getDailyBriefingDef: ToolDefinition = {
  id: 'getDailyBriefing',
  name: 'Get Daily Briefing',
  description: 'Get a summary and briefing for the day',
  domain: 'calendar',
  tags: ['calendar', 'briefing', 'summary', 'overview'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Generate a daily briefing with alerts and suggestions. Use for morning check-ins or "brief me on today".',
      parameters: dailyBriefingSchema,
      execute: async (params) => executeGetDailyBriefing(ctx, params),
    }),
};

const suggestMeetingTimeDef: ToolDefinition = {
  id: 'suggestMeetingTime',
  name: 'Suggest Meeting Time',
  description: 'Get optimal meeting time suggestions',
  domain: 'calendar',
  tags: ['calendar', 'suggest', 'optimal', 'schedule'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Suggest optimal times for a meeting. Use when user asks "When should I schedule this?" or needs help finding a good time.',
      parameters: suggestMeetingTimeSchema,
      execute: async (params) => executeSuggestMeetingTime(ctx, params),
    }),
};

const detectCalendarIssuesDef: ToolDefinition = {
  id: 'detectCalendarIssues',
  name: 'Detect Calendar Issues',
  description: 'Find scheduling problems, overload, and back-to-back issues',
  domain: 'calendar',
  tags: ['calendar', 'issues', 'problems', 'overload'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Analyze calendar for problems. Use when user asks "Am I overbooked?" or "Any scheduling issues?"',
      parameters: detectCalendarIssuesSchema,
      execute: async (params) => executeDetectCalendarIssues(ctx, params),
    }),
};

const scheduleEventNaturalDef: ToolDefinition = {
  id: 'scheduleEventNatural',
  name: 'Schedule Event (Natural Language)',
  description:
    'Schedule an event using natural language like "tomorrow at 3pm" or "next Tuesday morning"',
  domain: 'calendar',
  tags: ['calendar', 'schedule', 'natural', 'voice'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Schedule an event using natural language time expressions. Use when user says things like "schedule a meeting tomorrow at 3" or "add dentist appointment next Tuesday". Returns confirmation or asks for clarification.',
      parameters: scheduleEventNaturalSchema,
      execute: async (params) => executeScheduleEventNatural(ctx, params),
    }),
};

const getPreMeetingBriefingDef: ToolDefinition = {
  id: 'getPreMeetingBriefing',
  name: 'Get Pre-Meeting Briefing',
  description: 'Get preparation tips and context for upcoming meetings with relationship history',
  domain: 'calendar',
  tags: ['calendar', 'meeting', 'briefing', 'prep', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Get enriched briefings for upcoming meetings including prep tips, relationship history, past topics, and open commitments. Use when user asks "What should I know before my next meeting?" or is about to join a meeting.',
      parameters: preMeetingBriefingSchema,
      execute: async (params) => executeGetPreMeetingBriefing(ctx, params),
    }),
};

const getPostMeetingFollowUpDef: ToolDefinition = {
  id: 'getPostMeetingFollowUp',
  name: 'Get Post-Meeting Follow-Up',
  description: 'Prompt for action items and notes after a meeting',
  domain: 'calendar',
  tags: ['calendar', 'meeting', 'follow-up', 'actions'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Get follow-up prompts after a recent meeting to capture action items. Use when user just finished a meeting or says "my meeting just ended".',
      parameters: postMeetingFollowUpSchema,
      execute: async (params) => executeGetPostMeetingFollowUp(ctx, params),
    }),
};

const recordMeetingOutcomeDef: ToolDefinition = {
  id: 'recordMeetingOutcome',
  name: 'Record Meeting Outcome',
  description: 'Store meeting outcomes for future reference - topics, decisions, action items',
  domain: 'calendar',
  tags: ['calendar', 'meeting', 'memory', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Record the outcome of a meeting including topics discussed, commitments made, and action items. This information will be used to enrich future pre-meeting briefings. Use after user shares meeting details.',
      parameters: recordMeetingOutcomeSchema,
      execute: async (params) => {
        const { userId } = ctx;
        if (!userId) return 'I need to know who you are to record this.';
        try {
          return await executeRecordMeetingOutcome(userId, params);
        } catch (error) {
          log.error({ error: String(error), userId }, 'Failed to record meeting outcome');
          return "I wasn't able to save that, but I heard what you said. Could you try again?";
        }
      },
    }),
};

const checkConflictsDef: ToolDefinition = {
  id: 'checkConflicts',
  name: 'Check for Conflicts',
  description: 'Check if a proposed time conflicts with existing events',
  domain: 'calendar',
  tags: ['calendar', 'conflict', 'availability'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Check if a proposed time conflicts with existing events and get alternatives. Use when user proposes a time and you want to verify availability.',
      parameters: checkConflictsSchema,
      execute: async (params) => executeCheckConflicts(ctx, params),
    }),
};

const smartRescheduleDef: ToolDefinition = {
  id: 'smartReschedule',
  name: 'Smart Reschedule',
  description: 'Intelligently reschedule an event to a better time based on calendar patterns',
  domain: 'calendar',
  tags: ['calendar', 'reschedule', 'conflict', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Intelligently reschedule an event by finding the optimal new time based on calendar patterns, energy levels, and meeting context. Use when user wants to move a meeting or when a conflict is detected.',
      parameters: smartRescheduleSchema,
      execute: async (params) => {
        const { userId } = ctx;
        if (!userId) return 'I need to know who you are to reschedule events.';
        try {
          return await executeSmartReschedule(userId, params);
        } catch (error) {
          log.error({ error: String(error), userId }, 'Smart reschedule failed');
          return "I had trouble finding reschedule options. Could you tell me which meeting and when you'd prefer?";
        }
      },
    }),
};

const findBestTimeDef: ToolDefinition = {
  id: 'findBestTime',
  name: 'Find Best Time',
  description: 'Find the optimal time for a new event based on preferences and learned patterns',
  domain: 'calendar',
  tags: ['calendar', 'schedule', 'suggest', 'optimal', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Find the best time for a new event based on user preferences, learned patterns, and energy levels. Uses "Better Than Human" energy-aware scheduling to suggest times when the user is typically most productive. Use when user asks "when should I schedule this?" or needs help finding a good time.',
      parameters: findBestTimeSchema,
      execute: async (params) => executeFindBestTime(ctx, params),
    }),
};

const detectRecoveryNeedsDef: ToolDefinition = {
  id: 'detectRecoveryNeeds',
  name: 'Detect Recovery Needs',
  description: 'Proactively identify when user needs rest based on calendar load',
  domain: 'calendar',
  tags: ['calendar', 'recovery', 'wellbeing', 'burnout', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Detect if the user needs recovery time based on their calendar load and patterns. Use this proactively when you sense the user might be overwhelmed or when discussing workload.',
      parameters: emptyCalendarSchema,
      execute: async () => executeDetectRecoveryNeeds(ctx),
    }),
};

const findRecoveryOpportunitiesDef: ToolDefinition = {
  id: 'findRecoveryOpportunities',
  name: 'Find Recovery Opportunities',
  description: 'Find the best time slots for rest and recovery',
  domain: 'calendar',
  tags: ['calendar', 'recovery', 'rest', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Find optimal time slots for recovery, breaks, or deep rest. Use when user needs to find time to recharge or when proactively suggesting rest.',
      parameters: findRecoveryOpportunitiesSchema,
      execute: async (params) => executeFindRecoveryOpportunities(ctx, params),
    }),
};

const blockRecoveryTimeDef: ToolDefinition = {
  id: 'blockRecoveryTime',
  name: 'Block Recovery Time',
  description: 'Proactively block time for rest and recovery on the calendar',
  domain: 'calendar',
  tags: ['calendar', 'recovery', 'block', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        'Block time on the calendar for rest, deep work, or personal recovery. Use when user agrees to take a break or when proactively protecting their energy.',
      parameters: blockRecoveryTimeSchema,
      execute: async (params) => executeBlockRecoveryTime(ctx, params),
    }),
};

const getCalendarLoadSummaryDef: ToolDefinition = {
  id: 'getCalendarLoadSummary',
  name: 'Get Calendar Load Summary',
  description: 'Get a summary of calendar load and work patterns',
  domain: 'calendar',
  tags: ['calendar', 'load', 'analysis', 'better-than-human'],
  create: (ctx: ToolContext) =>
    llm.tool({
      description:
        "Get an analysis of the user's calendar load, including meeting hours, focus time, and patterns. Use when discussing workload, productivity, or when the user mentions feeling overwhelmed.",
      parameters: emptyCalendarSchema,
      execute: async () => executeGetCalendarLoadSummary(ctx),
    }),
};

export const smartCalendarTools: ToolDefinition[] = [
  getCalendarTodayDef,
  getCalendarWeekDef,
  createCalendarEventDef,
  updateCalendarEventDef,
  deleteCalendarEventDef,
  findFreeTimeDef,
  checkAvailabilityDef,
  getDailyBriefingDef,
  suggestMeetingTimeDef,
  detectCalendarIssuesDef,
  scheduleEventNaturalDef,
  getPreMeetingBriefingDef,
  getPostMeetingFollowUpDef,
  recordMeetingOutcomeDef,
  checkConflictsDef,
  smartRescheduleDef,
  findBestTimeDef,
  detectRecoveryNeedsDef,
  findRecoveryOpportunitiesDef,
  blockRecoveryTimeDef,
  getCalendarLoadSummaryDef,
];

export default smartCalendarTools;
