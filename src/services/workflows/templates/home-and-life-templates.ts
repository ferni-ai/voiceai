/**
 * Home, Commute & Financial Workflow Templates
 *
 * Pre-built body check-in, home arrival, wind-down, commute traffic, and
 * monthly subscription review templates.
 *
 * @module services/workflows/templates/home-and-life-templates
 */

import type { BuiltinTemplateDefinition } from './template-types.js';

export const HOME_AND_LIFE_TEMPLATES: BuiltinTemplateDefinition[] = [
  {
    id: 'posture-check',
    name: 'Body check-in',
    description: "A moment to notice how you're holding yourself",
    category: 'health_fitness',
    icon: 'leaf',
    trigger: {
      type: 'time',
      schedule: '0 * * * *', // Every hour
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Body check-in',
        params: {
          message: 'Quick body check - how are you sitting? Take a breath. Roll your shoulders.',
        },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '30 seconds',
    tags: ['self-care', 'mindfulness', 'body'],
    popularity: 65,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  // -------------------------------------------------------------------------
  // YOUR HOME - Warm, welcoming
  // -------------------------------------------------------------------------
  {
    id: 'arrive-home',
    name: 'Welcome home',
    description: "I'll make sure your home is ready for you when you arrive",
    category: 'home_automation',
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
        type: 'control_lights',
        name: 'Turn on lights',
        params: { zone: 'living_room', state: 'on', brightness: 80 },
      },
      {
        id: 'a2',
        type: 'set_thermostat',
        name: 'Adjust temperature',
        params: { temperature: 72, mode: 'auto' },
      },
      {
        id: 'a3',
        type: 'speak_message',
        name: 'Welcome home',
        params: { message: "Welcome home. I've got everything warmed up for you." },
      },
    ],
    variables: [
      {
        name: 'homeLocation',
        type: 'location',
        label: "Where's home?",
        defaultValue: null,
        required: true,
      },
      {
        name: 'preferredTemp',
        type: 'number',
        label: 'What temperature feels right?',
        defaultValue: 72,
        required: true,
      },
    ],
    estimatedTimeToSetup: '3 minutes',
    tags: ['home', 'comfort', 'arrival'],
    popularity: 92,
    featured: true,
    requiredIntegrations: ['smart_home'],
    requiredPermissions: ['location'],
  },

  {
    id: 'bedtime-routine',
    name: 'Wind-down ritual',
    description: "I'll help you transition to rest with soft lights and calm",
    category: 'evening_routine',
    icon: 'moon',
    trigger: {
      type: 'time',
      schedule: '0 22 * * *', // 10:00 PM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'control_lights',
        name: 'Dim lights',
        params: { zone: 'all', brightness: 20, color: 'warm' },
      },
      {
        id: 'a2',
        type: 'add_reminder',
        name: 'Set morning alarm',
        params: { time: '{{wakeTime}}', message: 'Good morning' },
      },
      {
        id: 'a3',
        type: 'speak_message',
        name: 'Bedtime message',
        params: { message: 'Lights dimmed, alarm set. Rest well tonight.' },
      },
    ],
    variables: [
      {
        name: 'bedtime',
        type: 'time',
        label: 'When do you like to wind down?',
        defaultValue: '22:00',
        required: true,
      },
      {
        name: 'wakeTime',
        type: 'time',
        label: 'When should I wake you?',
        defaultValue: '07:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '2 minutes',
    tags: ['evening', 'sleep', 'rest'],
    popularity: 89,
    featured: true,
    requiredIntegrations: ['smart_home'],
    requiredPermissions: [],
  },

  // -------------------------------------------------------------------------
  // GETTING AROUND - Helpful, not corporate
  // -------------------------------------------------------------------------
  {
    id: 'commute-traffic',
    name: 'Beat the traffic',
    description: "I'll let you know when to leave so you don't hit traffic",
    category: 'travel',
    icon: 'car',
    trigger: {
      type: 'time',
      schedule: '0 7 * * 1-5', // 7 AM weekdays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'custom',
        name: 'Check traffic',
        params: { from: '{{homeAddress}}', to: '{{workAddress}}' },
      },
      {
        id: 'a2',
        type: 'speak_message',
        name: 'Traffic update',
        params: {
          message:
            'Heads up - traffic looks {{trafficCondition}}. Leave by {{suggestedDeparture}} to get there on time.',
        },
      },
    ],
    variables: [
      {
        name: 'homeAddress',
        type: 'location',
        label: 'Where are you coming from?',
        defaultValue: null,
        required: true,
      },
      {
        name: 'workAddress',
        type: 'location',
        label: 'Where are you headed?',
        defaultValue: null,
        required: true,
      },
      {
        name: 'arrivalTime',
        type: 'time',
        label: 'When do you need to be there?',
        defaultValue: '09:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '3 minutes',
    tags: ['commute', 'travel', 'planning'],
    popularity: 86,
    featured: true,
    requiredIntegrations: ['google_maps'],
    requiredPermissions: ['location'],
  },

  // -------------------------------------------------------------------------
  // MONEY STUFF - Straightforward, helpful
  // -------------------------------------------------------------------------
  {
    id: 'subscription-review',
    name: 'Monthly money check',
    description: "Once a month, I'll remind you to peek at your subscriptions",
    category: 'financial',
    icon: 'wallet',
    trigger: {
      type: 'time',
      schedule: '0 10 1 * *', // 10 AM on the 1st of each month
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'custom',
        name: 'Get subscriptions',
        params: { query: 'active_subscriptions' },
      },
      {
        id: 'a2',
        type: 'speak_message',
        name: 'Subscription summary',
        params: {
          message:
            "It's the first of the month. You have {{count}} subscriptions adding up to {{total}} a month. Worth a quick look?",
        },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['money', 'subscriptions', 'review'],
    popularity: 72,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },
];
