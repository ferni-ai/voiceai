/**
 * Daily Routine & Focus Workflow Templates
 *
 * Pre-built morning routine, work/focus, and hydration check-in templates.
 *
 * @module services/workflows/templates/daily-routine-templates
 */

import type { BuiltinTemplateDefinition } from './template-types.js';

export const DAILY_ROUTINE_TEMPLATES: BuiltinTemplateDefinition[] = [
  // -------------------------------------------------------------------------
  // MORNING ROUTINES - Warm, caring framing
  // -------------------------------------------------------------------------
  {
    id: 'morning-briefing',
    name: 'Good morning check-in',
    description:
      "I'll greet you each morning with weather, what's on your calendar, and a little encouragement",
    category: 'morning_routine',
    icon: 'sunrise',
    trigger: {
      type: 'time',
      schedule: '0 7 * * *', // 7:00 AM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Good morning greeting',
        params: { message: 'Good morning! Let me catch you up on your day.' },
      },
      {
        id: 'a2',
        type: 'custom',
        name: 'Get weather',
        params: { integration: 'weather', query: 'current' },
      },
      {
        id: 'a3',
        type: 'custom',
        name: 'Get calendar events',
        params: { integration: 'calendar', query: 'today' },
      },
    ],
    variables: [
      {
        name: 'wakeTime',
        type: 'time',
        label: 'When do you usually wake up?',
        description: "I'll be there to greet you",
        defaultValue: '07:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['morning', 'daily', 'grounding'],
    popularity: 95,
    featured: true,
    requiredIntegrations: ['calendar'],
    requiredPermissions: [],
  },

  {
    id: 'morning-exercise-reminder',
    name: 'Gentle movement nudge',
    description: 'A friendly reminder to move your body - no pressure, just support',
    category: 'morning_routine',
    icon: 'lotus',
    trigger: {
      type: 'time',
      schedule: '0 6 * * 1-5', // 6:00 AM weekdays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Movement reminder',
        params: { message: 'Your body is ready to move. Even 10 minutes makes a difference.' },
      },
      {
        id: 'a2',
        type: 'log_habit',
        name: 'Log exercise reminder',
        params: { habitId: 'exercise', action: 'reminder_sent' },
      },
    ],
    variables: [
      {
        name: 'exerciseTime',
        type: 'time',
        label: 'Best time for your reminder',
        defaultValue: '06:00',
        required: true,
      },
      {
        name: 'daysOfWeek',
        type: 'string',
        label: 'Which days?',
        defaultValue: 'weekdays',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['morning', 'movement', 'wellness'],
    popularity: 85,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  // -------------------------------------------------------------------------
  // WORK & FOCUS - Supportive, not corporate
  // -------------------------------------------------------------------------
  {
    id: 'meeting-prep',
    name: 'Heads up before meetings',
    description: "I'll give you a quick heads up before your meetings so you feel prepared",
    category: 'work_productivity',
    icon: 'thought',
    trigger: {
      type: 'calendar',
      triggerOn: 'event_reminder',
      offsetMinutes: -10, // 10 minutes before
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'send_notification',
        name: 'Meeting notification',
        params: { title: 'Meeting coming up', body: '{{event.title}} in 10 minutes' },
      },
      {
        id: 'a2',
        type: 'custom',
        name: 'Get meeting context',
        params: { query: 'previous_meetings_with_attendees' },
      },
    ],
    variables: [
      {
        name: 'prepTime',
        type: 'number',
        label: 'How much notice would you like?',
        defaultValue: 10,
        required: true,
      },
    ],
    estimatedTimeToSetup: '2 minutes',
    tags: ['work', 'calendar', 'preparation'],
    popularity: 88,
    featured: true,
    requiredIntegrations: ['calendar'],
    requiredPermissions: ['calendar_read'],
  },

  {
    id: 'focus-time',
    name: 'Protect your focus',
    description: "When you need to concentrate, I'll help you stay undisturbed",
    category: 'work_productivity',
    icon: 'target',
    trigger: {
      type: 'calendar',
      triggerOn: 'event_start',
      eventFilter: { titleContains: 'focus' },
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Focus time started',
        params: { message: "Focus time. I've got your back - notifications silenced." },
      },
      {
        id: 'a2',
        type: 'custom',
        name: 'Enable DND',
        params: { action: 'enable_dnd' },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['focus', 'deep work', 'boundaries'],
    popularity: 82,
    featured: false,
    requiredIntegrations: ['calendar'],
    requiredPermissions: [],
  },

  // -------------------------------------------------------------------------
  // TAKING CARE OF YOURSELF - Gentle, supportive
  // -------------------------------------------------------------------------
  {
    id: 'hydration-reminder',
    name: 'Water check-in',
    description: 'A gentle nudge to stay hydrated throughout the day',
    category: 'health_fitness',
    icon: 'droplet',
    trigger: {
      type: 'time',
      schedule: '0 9-17/2 * * *', // Every 2 hours from 9 AM to 5 PM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Water reminder',
        params: { message: 'Hey, have you had some water lately? Your brain will thank you.' },
      },
      {
        id: 'a2',
        type: 'log_habit',
        name: 'Log water reminder',
        params: { habitId: 'hydration', action: 'reminder' },
      },
    ],
    variables: [
      {
        name: 'intervalHours',
        type: 'number',
        label: 'How often should I check in?',
        defaultValue: 2,
        required: true,
      },
    ],
    estimatedTimeToSetup: '30 seconds',
    tags: ['self-care', 'hydration', 'wellness'],
    popularity: 78,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },
];
