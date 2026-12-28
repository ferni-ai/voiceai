/**
 * Mindfulness, Reflection & Connection Workflow Templates
 *
 * Pre-built gratitude, weekly reflection, breathing break, morning
 * encouragement, friendship reminder, and daily intention templates.
 *
 * @module services/workflows/templates/mindfulness-templates
 */

import type { BuiltinTemplateDefinition } from './template-types.js';

export const MINDFULNESS_TEMPLATES: BuiltinTemplateDefinition[] = [
  // -------------------------------------------------------------------------
  // GRATITUDE & REFLECTION - Gentle growth
  // -------------------------------------------------------------------------
  {
    id: 'evening-gratitude',
    name: 'Evening gratitude moment',
    description: 'A gentle pause before bed to notice what went well today',
    category: 'evening_routine',
    icon: 'sparkles',
    trigger: {
      type: 'time',
      schedule: '0 21 * * *', // 9:00 PM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Gratitude prompt',
        params: {
          message: 'Before the day ends... what made you smile today? Even something small counts.',
        },
      },
    ],
    variables: [
      {
        name: 'gratitudeTime',
        type: 'time',
        label: 'When would you like this moment?',
        description: 'Usually works well an hour or so before sleep',
        defaultValue: '21:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['gratitude', 'reflection', 'evening', 'mindfulness'],
    popularity: 89,
    featured: true,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'weekly-reflection',
    name: 'Sunday reflection',
    description: 'A calm Sunday moment to look back at your week and set intentions',
    category: 'evening_routine',
    icon: 'notebook',
    trigger: {
      type: 'time',
      schedule: '0 19 * * 0', // 7:00 PM on Sundays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Reflection prompt',
        params: {
          message:
            "Hey. It's Sunday evening. Want to spend a few minutes looking back at this week? What felt good? What do you want more of next week?",
        },
      },
    ],
    variables: [
      {
        name: 'reflectionTime',
        type: 'time',
        label: 'When on Sunday works best?',
        description: 'Many people like Sunday evening, but you do you',
        defaultValue: '19:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['reflection', 'weekly', 'planning', 'growth'],
    popularity: 82,
    featured: true,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'breathing-break',
    name: 'Breathing break',
    description: "A quick reminder to pause and breathe - you'll be surprised how much it helps",
    category: 'health_fitness',
    icon: 'wind',
    trigger: {
      type: 'time',
      schedule: '0 14 * * 1-5', // 2:00 PM weekdays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Breathing prompt',
        params: {
          message:
            "Quick breathing break? Just 3 deep breaths. Breathe in... hold... breathe out. You've got this.",
        },
      },
    ],
    variables: [
      {
        name: 'breakTime',
        type: 'time',
        label: 'When could you use a pause?',
        description: 'Usually that afternoon slump is a good time',
        defaultValue: '14:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['breathing', 'mindfulness', 'stress', 'wellbeing'],
    popularity: 78,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'positive-affirmation',
    name: 'Morning encouragement',
    description: 'Start each day with a personalized word of encouragement',
    category: 'morning_routine',
    icon: 'heart',
    trigger: {
      type: 'time',
      schedule: '0 8 * * *', // 8:00 AM
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Morning affirmation',
        params: {
          message:
            "Hey {{name}}. Just wanted to remind you: you're doing better than you think. Today's going to be good.",
        },
      },
    ],
    variables: [
      {
        name: 'name',
        type: 'string',
        label: 'What should I call you?',
        defaultValue: 'friend',
        required: true,
      },
      {
        name: 'affirmationTime',
        type: 'time',
        label: 'When would this help most?',
        defaultValue: '08:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['affirmation', 'encouragement', 'morning', 'positivity'],
    popularity: 75,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'connect-with-friend',
    name: 'Friendship reminder',
    description: 'A gentle nudge to reach out to someone you care about',
    category: 'social',
    icon: 'message',
    trigger: {
      type: 'time',
      schedule: '0 12 * * 3', // Noon on Wednesdays
      timezone: 'America/New_York',
    },
    conditions: [],
    actions: [
      {
        id: 'a1',
        type: 'speak_message',
        name: 'Connection prompt',
        params: {
          message:
            "It's been a while since you reached out to someone. Maybe a quick text to check in? Often the people we care about are just waiting for a reason to talk.",
        },
      },
    ],
    variables: [],
    estimatedTimeToSetup: '1 minute',
    tags: ['social', 'connection', 'friendship', 'relationships'],
    popularity: 71,
    featured: false,
    requiredIntegrations: [],
    requiredPermissions: [],
  },

  {
    id: 'daily-intention',
    name: 'Morning intention',
    description: 'Start each day with one clear thing you want to focus on',
    category: 'morning_routine',
    icon: 'target',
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
        name: 'Intention prompt',
        params: {
          message:
            "Good morning. Before the day takes over... what's one thing you want to make sure happens today?",
        },
      },
    ],
    variables: [
      {
        name: 'intentionTime',
        type: 'time',
        label: 'When do you want this prompt?',
        description: 'Works best before you check your phone',
        defaultValue: '07:00',
        required: true,
      },
    ],
    estimatedTimeToSetup: '1 minute',
    tags: ['intention', 'focus', 'morning', 'productivity'],
    popularity: 84,
    featured: true,
    requiredIntegrations: [],
    requiredPermissions: [],
  },
];
