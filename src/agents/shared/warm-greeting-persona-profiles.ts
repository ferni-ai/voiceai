/**
 * Data-driven dynamic greeting builder for profile-backed personas
 * (coaches + Peter John & Nate Holloway mentors).
 *
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting-persona-profiles
 */

import {
  buildHumanizedGreeting,
  getTimePeriod,
  pick,
  selectMiddleBucket,
  type GreetingContext,
} from './warm-greeting-building-blocks.js';
import {
  COACH_GREETING_PROFILES,
  type PersonaGreetingProfile,
} from './warm-greeting-coach-profiles.js';

const MENTOR_GREETING_PROFILES: Record<string, PersonaGreetingProfile> = {
  'peter-john': {
    openers: {
      earlyMorning: [
        { text: 'Hey.', emotion: 'curious', energy: 'calm', speed: 0.9 },
        { text: 'Morning.', emotion: null, energy: 'calm', speed: 0.88 },
        { text: '...hey.', emotion: 'curious', energy: 'calm', speed: 0.88, halfStarted: true },
      ],
      morning: [
        { text: 'Hey!', emotion: 'curious', energy: 'warm', speed: 0.95 },
        { text: 'Peter here.', emotion: 'happy', energy: 'warm', speed: 0.92 },
        { text: 'Oh— hey.', emotion: 'curious', energy: 'warm', speed: 0.92, halfStarted: true },
      ],
      afternoon: [
        { text: 'Hey!', emotion: 'curious', energy: 'warm', speed: 0.95 },
        {
          text: 'Oh, interesting.',
          emotion: 'curious',
          energy: 'warm',
          speed: 0.92,
          halfStarted: true,
        },
        { text: 'Hey.', emotion: 'curious', energy: 'warm', speed: 0.92 },
      ],
      evening: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.9 },
        { text: 'Evening.', emotion: null, energy: 'calm', speed: 0.88 },
        { text: '...hey.', emotion: 'curious', energy: 'calm', speed: 0.88, halfStarted: true },
      ],
      lateNight: [
        { text: 'Hey.', emotion: 'curious', energy: 'calm', speed: 0.85, volume: 0.9 },
        {
          text: 'Burning the midnight oil?',
          emotion: 'curious',
          energy: 'calm',
          speed: 0.85,
          volume: 0.88,
        },
        {
          text: '...hey.',
          emotion: 'affectionate',
          energy: 'calm',
          speed: 0.82,
          volume: 0.88,
          halfStarted: true,
        },
      ],
    },
    middles: {
      neutral: [
        'What are you thinking about?',
        "What's interesting?",
        "What's on your mind?",
        "What's caught your attention?",
      ],
      hadHardTime: ['How are you doing?', "What's going on?", 'Everything okay?'],
      lateNight: ['Late night research?', 'Something on your mind?', "Can't stop thinking?"],
      returningAfterLongTime: [
        'What have you been exploring?',
        "What's new in your world?",
        'What have you discovered?',
      ],
    },
    options: {
      defaultEmotion: 'curious',
      nameChance: 0.2,
      breathChance: 0.35,
      landingDuration: { min: 420, max: 580 },
    },
  },
  'joel-dickson': {
    openers: {
      earlyMorning: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.92 },
        { text: 'Morning.', emotion: 'affectionate', energy: 'calm', speed: 0.9 },
        { text: 'Oh— hey.', emotion: 'curious', energy: 'warm', speed: 0.92, halfStarted: true },
      ],
      morning: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Nate here.', emotion: 'happy', energy: 'warm', speed: 0.94 },
        { text: 'Oh— hey!', emotion: 'excited', energy: 'warm', speed: 0.96, halfStarted: true },
      ],
      afternoon: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Hey there.', emotion: 'affectionate', energy: 'warm', speed: 0.92 },
        { text: 'Oh, good.', emotion: 'happy', energy: 'warm', speed: 0.94, halfStarted: true },
      ],
      evening: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.9 },
        {
          text: '...hey.',
          emotion: 'affectionate',
          energy: 'calm',
          speed: 0.88,
          halfStarted: true,
        },
        { text: 'Evening.', emotion: 'affectionate', energy: 'calm', speed: 0.88 },
      ],
      lateNight: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.86, volume: 0.9 },
        {
          text: '...hey.',
          emotion: 'sympathetic',
          energy: 'calm',
          speed: 0.84,
          volume: 0.88,
          halfStarted: true,
        },
        {
          text: "Can't sleep either, huh?",
          emotion: 'affectionate',
          energy: 'calm',
          speed: 0.84,
          volume: 0.88,
        },
      ],
    },
    middles: {
      neutral: ["What's on your mind?", 'How are you doing?', "What's going on?", 'Talk to me.'],
      hadHardTime: ["What's going on?", 'Talk to me.', 'How are you holding up?'],
      lateNight: ['Something weighing on you?', "What's keeping you up?", "What's on your mind?"],
      returningAfterLongTime: [
        "I've been thinking about you.",
        "It's good to hear from you.",
        'How have you been?',
      ],
    },
    options: {
      defaultEmotion: 'happy',
      nameChance: 0.3,
      breathChance: 0.2,
      landingDuration: { min: 380, max: 520 },
    },
  },
};

const ALL_PROFILES: Record<string, PersonaGreetingProfile> = {
  ...COACH_GREETING_PROFILES,
  ...MENTOR_GREETING_PROFILES,
};

/** Build a context-aware greeting for a profile-backed persona, or null if unhandled. */
export function buildProfiledPersonaGreeting(
  personaId: string,
  hour: number,
  ctx?: GreetingContext
): string | null {
  if (!Object.hasOwn(ALL_PROFILES, personaId)) return null;
  const profile = ALL_PROFILES[personaId];

  const context = ctx || {};
  const timePeriod = getTimePeriod(hour);
  const opener = pick(profile.openers[timePeriod]);
  const middle = pick(profile.middles[selectMiddleBucket(ctx, timePeriod)]);
  return buildHumanizedGreeting(opener, middle, context, profile.options);
}
