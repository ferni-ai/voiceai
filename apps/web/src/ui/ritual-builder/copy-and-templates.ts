/**
 * Ritual Builder Humanized Copy & Behavioral Science Templates
 *
 * @module ritual-builder/copy-and-templates
 */

import { t } from '../../i18n/index.js';
import type { RitualTemplate } from './types.js';

export const builderCopy = () => ({
  title: t('rituals.title', 'Create Custom Practice'),
  templateIntro: t('rituals.templateIntro', 'Choose a starting point or build from scratch'),
  customizeTitle: t('rituals.customizeTitle', 'Make it yours'),
  calendarTitle: t('rituals.calendarTitle', 'Add to Calendar'),
  previewTitle: t('rituals.previewTitle', 'Looking good'),
  fieldLabels: {
    name: t('rituals.fields.name', 'Give it a name'),
    description: t('rituals.fields.description', 'What will you do?'),
    duration: t('rituals.fields.duration', 'How long?'),
    frequency: t('rituals.fields.frequency', 'How often?'),
    time: t('rituals.fields.time', 'Best time'),
    scheduleInCalendar: t('rituals.fields.scheduleInCalendar', 'Add to your calendar'),
    specificTime: t('rituals.fields.specificTime', 'Specific time'),
    reminders: t('rituals.fields.reminders', 'Remind me'),
  },
  placeholders: {
    name: t('rituals.placeholders.name', 'My Morning Practice'),
    description: t('rituals.placeholders.description', "A brief description of what you'll do..."),
  },
  buttons: {
    preview: t('rituals.buttons.preview', 'Preview'),
    edit: t('rituals.buttons.edit', 'Adjust'),
    save: t('rituals.buttons.save', 'Create Practice'),
    close: t('rituals.buttons.close', 'Close'),
    back: t('rituals.buttons.back', 'Go back'),
    suggestTimes: t('rituals.buttons.suggestTimes', 'Find best time'),
    skipCalendar: t('rituals.buttons.skipCalendar', 'Skip calendar'),
  },
  calendar: {
    enabled: t('rituals.calendar.enabled', "I'll add this to your calendar with reminders"),
    disabled: t('rituals.calendar.disabled', 'No calendar events'),
    loadingSuggestions: t('rituals.calendar.loadingSuggestions', 'Finding the best times...'),
    noSuggestions: t('rituals.calendar.noSuggestions', 'No suggestions found'),
    suggestion: t('rituals.calendar.suggestion', 'Your calendar shows this time is usually free'),
  },
  validation: {
    nameRequired: t('rituals.validation.nameRequired', 'Every practice needs a name'),
  },
  confirmation: {
    created: t('rituals.confirmation.created', "Your practice is ready. You've got this."),
    withCalendar: t(
      'rituals.confirmation.withCalendar',
      "Your practice is scheduled. I'll remind you!"
    ),
  },
});

export const ritualTemplates = (): RitualTemplate[] => [
  {
    name: t('rituals.templates.morningCheckin.name', 'Morning Check-in'),
    humanName: t('rituals.templates.morningCheckin.humanName', 'Morning moment'),
    icon: 'sunny',
    defaults: {
      duration: '2 min',
      frequency: 'daily',
      preferredTime: 'morning',
      description: t(
        'rituals.templates.morningCheckin.description',
        'Start the day with intention'
      ),
    },
    keystonePotential: 85,
    habitLoop: {
      cue: t('rituals.templates.morningCheckin.cue', 'After your feet hit the floor'),
      routine: t('rituals.templates.morningCheckin.routine', 'Pause, breathe, set one intention'),
      reward: t('rituals.templates.morningCheckin.reward', 'Feeling of clarity and control'),
    },
    stacksWellWith: [
      t('rituals.templates.morningCheckin.stacksWith1', 'Gratitude pause'),
      t('rituals.templates.morningCheckin.stacksWith2', 'Movement'),
    ],
    tinyVersion: t(
      'rituals.templates.morningCheckin.tinyVersion',
      'Just pause and take one conscious breath'
    ),
    outcomePreview: t(
      'rituals.templates.morningCheckin.outcomePreview',
      'In 30 days: More focused mornings, clearer priorities'
    ),
    mayaGuidance: t(
      'rituals.templates.morningCheckin.mayaGuidance',
      'This is a keystone habit—it tends to make other good choices easier.'
    ),
  },
  {
    name: t('rituals.templates.gratitudeMoment.name', 'Gratitude Moment'),
    humanName: t('rituals.templates.gratitudeMoment.humanName', 'Gratitude pause'),
    icon: 'heart',
    defaults: {
      duration: '1 min',
      frequency: 'daily',
      preferredTime: 'evening',
      description: t(
        'rituals.templates.gratitudeMoment.description',
        'Name three things you appreciate'
      ),
    },
    keystonePotential: 70,
    habitLoop: {
      cue: t(
        'rituals.templates.gratitudeMoment.cue',
        'When you put your phone on the charger at night'
      ),
      routine: t(
        'rituals.templates.gratitudeMoment.routine',
        'Name three things—big or small—that were good today'
      ),
      reward: t('rituals.templates.gratitudeMoment.reward', 'Warm feeling of appreciation'),
    },
    stacksWellWith: [
      t('rituals.templates.gratitudeMoment.stacksWith1', 'Evening wind-down'),
      t('rituals.templates.gratitudeMoment.stacksWith2', 'Journaling'),
    ],
    tinyVersion: t(
      'rituals.templates.gratitudeMoment.tinyVersion',
      'Notice just one good thing from today'
    ),
    outcomePreview: t(
      'rituals.templates.gratitudeMoment.outcomePreview',
      'In 30 days: Better sleep, more positive outlook'
    ),
    mayaGuidance: t(
      'rituals.templates.gratitudeMoment.mayaGuidance',
      "Evening gratitude helps your brain process the day. Even on hard days, there's always one thing."
    ),
  },
  {
    name: t('rituals.templates.weeklyReview.name', 'Weekly Review'),
    humanName: t('rituals.templates.weeklyReview.humanName', 'Weekly reflection'),
    icon: 'calendar',
    defaults: {
      duration: '10 min',
      frequency: 'weekly',
      preferredTime: 'morning',
      description: t('rituals.templates.weeklyReview.description', 'Reflect on wins and learnings'),
    },
    keystonePotential: 75,
    habitLoop: {
      cue: t('rituals.templates.weeklyReview.cue', 'Sunday morning with coffee/tea'),
      routine: t(
        'rituals.templates.weeklyReview.routine',
        'Review wins, note learnings, set intentions for the week'
      ),
      reward: t('rituals.templates.weeklyReview.reward', 'Sense of progress and direction'),
    },
    stacksWellWith: [
      t('rituals.templates.weeklyReview.stacksWith1', 'Calendar review'),
      t('rituals.templates.weeklyReview.stacksWith2', 'Planning session'),
    ],
    tinyVersion: t(
      'rituals.templates.weeklyReview.tinyVersion',
      'Write down just one win from the week'
    ),
    outcomePreview: t(
      'rituals.templates.weeklyReview.outcomePreview',
      'In 3 months: Clear sense of progress, better decisions'
    ),
    mayaGuidance: t(
      'rituals.templates.weeklyReview.mayaGuidance',
      'This is where the magic happens—seeing patterns over time that daily life hides.'
    ),
  },
  {
    name: t('rituals.templates.custom.name', 'Custom'),
    humanName: t('rituals.templates.custom.humanName', 'Start fresh'),
    icon: 'plus',
    defaults: {},
    keystonePotential: 50,
    habitLoop: {
      cue: t('rituals.templates.custom.cue', 'You choose the trigger'),
      routine: t('rituals.templates.custom.routine', 'You design the practice'),
      reward: t('rituals.templates.custom.reward', 'You define what success feels like'),
    },
    stacksWellWith: [],
    tinyVersion: t(
      'rituals.templates.custom.tinyVersion',
      'Start with the smallest possible version'
    ),
    outcomePreview: t(
      'rituals.templates.custom.outcomePreview',
      "A practice that's uniquely yours"
    ),
    mayaGuidance: t(
      'rituals.templates.custom.mayaGuidance',
      "Let's build something that fits your life perfectly. I'll help you make it stick."
    ),
  },
];
