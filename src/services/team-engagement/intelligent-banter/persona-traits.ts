/**
 * Time-of-day, relationship depth, and per-persona banter trait tables.
 */

import type { PersonaBanterTrait, RelationshipProfile, TimeEnergyProfile } from './types.js';

export const TIME_ENERGY: Record<string, TimeEnergyProfile> = {
  morning: { greeting: 'Hey!', energy: 'high', style: 'bright' },
  afternoon: { greeting: 'Hey!', energy: 'medium', style: 'steady' },
  evening: { greeting: 'Hey.', energy: 'medium', style: 'calm' },
  night: { greeting: 'Hey.', energy: 'low', style: 'gentle' },
};

export const RELATIONSHIP_PROFILES: Record<string, RelationshipProfile> = {
  new: { warmth: 'friendly', canUseNicknames: false, callbacks: false },
  building: { warmth: 'friendly', canUseNicknames: false, callbacks: true },
  established: { warmth: 'warm', canUseNicknames: true, callbacks: true },
  deep: { warmth: 'intimate', canUseNicknames: true, callbacks: true },
};

export const PERSONA_BANTER_TRAITS: Record<string, PersonaBanterTrait> = {
  ferni: {
    style: 'warm and brief',
    topicPhrases: {
      habits: 'Maya knows habits.',
      calendar: 'Alex will sort that.',
      planning: 'Jordan lives for this.',
      research: 'Peter will find the pattern.',
      wisdom: 'Nayan has perspective.',
      work: 'Alex can help with that.',
      stress: "You're in good hands.",
      default: "They've got you.",
    },
    emotionModifiers: {
      stressed: "You're in good hands.",
      negative: 'Take care.',
      excited: 'This is gonna be good.',
      default: '',
    },
    timeModifiers: {
      morning: 'Good energy for this.',
      night: "They'll take good care of you.",
      default: '',
    },
    relationshipWarmth: {
      deep: 'You know how good they are.',
      established: 'They always come through.',
      default: '',
    },
    reasonPhrases: {
      scheduling: 'Calendar stuff.',
      habits: 'Habit building time.',
      planning: 'Vision time.',
      research: 'Data time.',
      wisdom: 'Deep stuff.',
      default: '',
    },
  },
  'alex-chen': {
    style: 'efficient and caring',
    topicPhrases: {
      habits: 'Maya will build that system.',
      planning: 'Jordan will dream it up.',
      research: 'Peter will crunch that.',
      wisdom: 'Nayan has the long view.',
      coaching: 'Ferni will help.',
      stress: 'One step at a time.',
      default: "They've got this.",
    },
    emotionModifiers: {
      stressed: 'Breathe. One thing at a time.',
      negative: "They'll help.",
      excited: "Let's make it happen.",
      default: '',
    },
    timeModifiers: { morning: 'Peak productivity time.', night: 'Wind-down mode.', default: '' },
    relationshipWarmth: {
      deep: "You know I've got you.",
      established: 'We make a good team.',
      default: '',
    },
    reasonPhrases: {
      habits: 'Routine building.',
      planning: 'Vision stuff.',
      research: 'Pattern finding.',
      wisdom: 'The big questions.',
      default: '',
    },
  },
  'maya-santos': {
    style: 'gentle and supportive',
    topicPhrases: {
      calendar: 'Alex will organize that.',
      planning: 'Jordan sees the vision.',
      research: 'Peter will analyze.',
      wisdom: 'Nayan knows.',
      coaching: 'Ferni will guide you.',
      stress: 'Small steps.',
      default: "They're perfect for this.",
    },
    emotionModifiers: {
      stressed: 'Small steps. You got this.',
      negative: "They'll be there.",
      excited: 'Love this energy!',
      default: '',
    },
    timeModifiers: {
      morning: 'Morning momentum!',
      night: 'Rest is part of the system.',
      default: '',
    },
    relationshipWarmth: {
      deep: "We've built something real together.",
      established: "You're doing great.",
      default: '',
    },
    reasonPhrases: {
      scheduling: 'Calendar help.',
      planning: 'Dream building.',
      research: 'Data stuff.',
      wisdom: 'The deeper why.',
      default: '',
    },
  },
  'jordan-taylor': {
    style: 'energetic and brief',
    topicPhrases: {
      habits: 'Maya makes dreams real.',
      calendar: 'Alex will schedule it.',
      research: 'Peter sees patterns.',
      wisdom: 'Nayan grounds it.',
      coaching: 'Ferni will help.',
      stress: 'You got this.',
      default: "They've got this!",
    },
    emotionModifiers: {
      stressed: "Deep breath. You've got this.",
      negative: 'Better things ahead.',
      excited: "Yes! Let's go!",
      default: '',
    },
    timeModifiers: { morning: 'Morning magic!', night: 'Dream time.', default: '' },
    relationshipWarmth: {
      deep: "Look how far you've come!",
      established: 'We dream big together.',
      default: '',
    },
    reasonPhrases: {
      habits: 'System building.',
      scheduling: 'Calendar time.',
      research: 'Data dive.',
      wisdom: 'Soul searching.',
      default: '',
    },
  },
  'nayan-patel': {
    style: 'measured and calm',
    topicPhrases: {
      habits: 'Maya understands practice.',
      calendar: 'Alex brings order.',
      planning: 'Jordan has vision.',
      research: 'Peter sees patterns.',
      coaching: 'Ferni will guide.',
      stress: 'Breathe.',
      default: 'They will help.',
    },
    emotionModifiers: {
      stressed: 'Breathe. This too shall pass.',
      negative: 'They understand.',
      excited: 'Beautiful energy.',
      default: '',
    },
    timeModifiers: {
      morning: 'Fresh beginnings.',
      night: 'The quiet hours have wisdom.',
      default: '',
    },
    relationshipWarmth: {
      deep: 'Our conversations have meant much.',
      established: 'Growth takes time. You have it.',
      default: '',
    },
    reasonPhrases: {
      habits: 'The daily practice.',
      scheduling: 'Ordering time.',
      planning: 'Building vision.',
      research: 'Finding patterns.',
      default: '',
    },
  },
  'peter-john': {
    style: 'quick and data-focused',
    topicPhrases: {
      habits: 'Maya builds systems.',
      calendar: 'Alex optimizes.',
      planning: 'Jordan dreams big.',
      wisdom: 'Nayan has perspective.',
      coaching: 'Ferni knows.',
      stress: 'The data helps.',
      default: "They'll help.",
    },
    emotionModifiers: {
      stressed: 'Numbers bring clarity.',
      negative: 'They see the path.',
      excited: 'The patterns look good!',
      default: '',
    },
    timeModifiers: { morning: 'Peak analysis hours.', night: 'Reflection time.', default: '' },
    relationshipWarmth: {
      deep: 'Your data tells a good story.',
      established: 'The patterns are interesting.',
      default: '',
    },
    reasonPhrases: {
      habits: 'System design.',
      scheduling: 'Time optimization.',
      planning: 'Vision building.',
      wisdom: 'The bigger picture.',
      default: '',
    },
  },
};

const PERSONA_FIRST_NAMES: Record<string, string> = {
  ferni: 'Ferni',
  'alex-chen': 'Alex',
  'maya-santos': 'Maya',
  'jordan-taylor': 'Jordan',
  'nayan-patel': 'Nayan',
  'peter-john': 'Peter',
};

export function getPersonaFirstName(personaId: string): string {
  return PERSONA_FIRST_NAMES[personaId] ?? personaId;
}
