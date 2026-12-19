/**
 * Event, Habit, Calendar & Location Workflow Templates
 *
 * Pre-built screen break, small-wins celebration, habit-event, calendar,
 * and geofence arrival templates.
 *
 * @module services/workflows/templates/event-and-location-templates
 */

import type { BuiltinTemplateDefinition } from './template-types.js';

export const EVENT_AND_LOCATION_TEMPLATES: BuiltinTemplateDefinition[] = [
  {
    id: 'screen-break',
    name: 'Screen break nudge',
    description: 'A reminder to look up and away from screens - your eyes will thank you',
    category: 'work_productivity',
    icon: 'eye',
    trigger: {
      type: 'time',
      schedule: '0 11,15 * * 1-5', // 11 AM and 3 PM weekdays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Screen break',
        params: {
          message:
            'Quick screen break? Look at something 20 feet away for 20 seconds. Your eyes have been working hard.',
        },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['eyes', 'health', 'screen', 'break', 'productivity'],
    popularity: 73,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'celebration-reminder',
    name: 'Small wins tracker',
    description: "At the end of each day, I'll help you notice what you accomplished",
    category: 'evening_routine',
    icon: 'trophy',
    trigger: {
      type: 'time',
      schedule: '0 18 * * *', // 6:00 PM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Celebration prompt',
        params: {
          message:
            "Day's wrapping up. What's one thing you did today that you feel good about? Even finishing that one email counts.",
        },
      },
    ],
    variables: [
      {
        name: 'celebrationTime',
        type: 'time',
        label: 'When does your workday usually end?',
        defaultValue: '18:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['celebration', 'wins', 'accomplishment', 'positivity'],
    popularity: 77,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  // -------------------------------------------------------------------------
  // EVENT-BASED TRIGGERS - Habit & Calendar
  // -------------------------------------------------------------------------
  {
    id: 'habit-streak-celebration',
    name: 'Celebrate your streaks',
    description: "When you hit a 7-day streak on any habit, I'll celebrate with you",
    category: 'health_fitness',
    icon: 'flame',
    trigger: {
      type: 'event',
      eventName: 'streak_achieved',
      conditions: {},
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Celebrate streak',
        params: {
          message:
            "🔥 You just hit a {{streak}}-day streak on {{habitName}}! That's real commitment showing.",
        },
      },
      {
        id: 'a2',
        type: 'send_notification',
        name: 'Streak notification',
        params: { title: '🔥 Streak!', body: '{{streak}} days of {{habitName}}!' },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['habits', 'streaks', 'celebration', 'motivation'],
    popularity: 85,
    featured: true,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'habit-logged-encouragement',
    name: 'Encouragement when you log habits',
    description: 'A quick word of encouragement every time you complete a habit',
    category: 'health_fitness',
    icon: 'check',
    trigger: {
      type: 'event',
      eventName: 'habit_logged',
      conditions: {},
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Encourage',
        params: { message: "Nice! {{habitName}} logged. That's {{streak}} days in a row now." },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['habits', 'encouragement', 'tracking'],
    popularity: 68,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'meeting-prep',
    name: 'Meeting prep reminder',
    description: "I'll remind you 15 minutes before calendar events to get ready",
    category: 'work_productivity',
    icon: 'calendar',
    trigger: {
      type: 'calendar',
      triggerOn: 'event_reminder',
      offsetMinutes: -15,
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Prep reminder',
        params: {
          message: 'Heads up - you have "{{eventTitle}}" in 15 minutes. Anything you need to prep?',
        },
      },
    ],
    variables: [
      {
        name: 'reminderMinutes',
        type: 'number',
        label: 'How many minutes before?',
        description: 'How much heads up do you need?',
        defaultValue: 15,
        required: true,
      },
    ],
    estimatedTimeToSetup: '2 minutes',
    tags: ['calendar', 'meetings', 'preparation', 'work'],
    popularity: 80,
    featured: true,
    requiredIntegrations: ['calendar'],
    requiredPermissions: [],
  },

  {
    id: 'location-home-arrival',
    name: 'Home arrival wind-down',
    description: "When you arrive home, I'll check in and help you transition",
    category: 'evening_routine',
    icon: 'home',
    trigger: {
      type: 'location',
      locationName: 'home',
      radiusMeters: 100,
      triggerOn: 'enter',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Home greeting',
        params: {
          message: 'Welcome home. How was your day? Anything you want to leave at the door?',
        },
      },
    ],
    variables: [
      {
        name: 'homeAddress',
        type: 'location',
        label: 'Where is home?',
        description: 'Your home address or coordinates',
        defaultValue: '',
        required: true,
      },
    ],
    estimatedTimeToSetup: '2 minutes',
    tags: ['location', 'home', 'wind-down', 'transition'],
    popularity: 72,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: ['location'],
  },

  {
    id: 'location-work-focus',
    name: 'Work arrival focus mode',
    description: "When you arrive at work, I'll help you get into focus mode",
    category: 'work_productivity',
    icon: 'briefcase',
    trigger: {
      type: 'location',
      locationName: 'work',
      radiusMeters: 100,
      triggerOn: 'enter',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Work focus',
        params: {
          message: "You're at work. What's the one thing that would make today successful?",
        },
      },
    ],
    variables: [
      {
        name: 'workAddress',
        type: 'location',
        label: 'Where is your workplace?',
        description: 'Your office address or coordinates',
        defaultValue: '',
        required: true,
      },
    ],
    estimatedTimeToSetup: '2 minutes',
    tags: ['location', 'work', 'focus', 'productivity'],
    popularity: 70,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: ['location'],
  },
];
