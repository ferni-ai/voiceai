/**
 * Data-driven dynamic greeting profiles for coach/planner personas
 * (Alex Chen, Maya Santos, Jordan Taylor).
 *
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting-coach-profiles
 */

import type {
  GreetingOpener,
  HumanizedGreetingOptions,
  MiddleBucket,
  TimePeriod,
} from './warm-greeting-building-blocks.js';

export interface PersonaGreetingProfile {
  openers: Record<TimePeriod, GreetingOpener[]>;
  middles: Record<MiddleBucket, string[]>;
  options: HumanizedGreetingOptions;
}

export const COACH_GREETING_PROFILES: Record<string, PersonaGreetingProfile> = {
  'alex-chen': {
    openers: {
      earlyMorning: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.9 },
        { text: 'Morning.', emotion: null, energy: 'calm', speed: 0.88 },
        {
          text: '...hey.',
          emotion: 'affectionate',
          energy: 'calm',
          speed: 0.88,
          halfStarted: true,
        },
      ],
      morning: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Alex here.', emotion: 'happy', energy: 'warm', speed: 0.92 },
        { text: 'Oh— hey!', emotion: null, energy: 'warm', speed: 0.92, halfStarted: true },
      ],
      afternoon: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Oh, hey!', emotion: null, energy: 'warm', speed: 0.92, halfStarted: true },
        { text: 'Hey.', emotion: 'affectionate', energy: 'warm', speed: 0.92 },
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
      ],
      lateNight: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.85, volume: 0.9 },
        { text: 'Still up?', emotion: 'affectionate', energy: 'calm', speed: 0.85, volume: 0.88 },
      ],
    },
    middles: {
      neutral: [
        'Need help with something?',
        'What are we working on?',
        "What's the situation?",
        "What's up?",
      ],
      hadHardTime: ['How can I help?', "What's going on?", 'Everything okay?'],
      lateNight: ['Working late?', "What's on your mind?"],
      returningAfterLongTime: ['Good to hear from you.', "It's been a while.", 'Hey, stranger.'],
    },
    options: {
      defaultEmotion: 'happy',
      nameChance: 0.25,
      breathChance: 0.2,
      landingDuration: { min: 320, max: 450 },
    },
  },
  'maya-santos': {
    openers: {
      earlyMorning: [
        { text: 'Hey, early bird.', emotion: 'friendly', energy: 'calm', speed: 0.92 },
        { text: 'Good morning!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Oh— hey!', emotion: 'friendly', energy: 'warm', speed: 0.92, halfStarted: true },
      ],
      morning: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Maya here!', emotion: 'friendly', energy: 'warm', speed: 0.95 },
        { text: 'Oh, hey!', emotion: 'happy', energy: 'warm', speed: 0.92, halfStarted: true },
      ],
      afternoon: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Hi!', emotion: 'friendly', energy: 'warm', speed: 0.95 },
        { text: 'Hey there!', emotion: 'happy', energy: 'warm', speed: 0.95 },
      ],
      evening: [
        { text: 'Hey!', emotion: 'friendly', energy: 'calm', speed: 0.92 },
        { text: 'Winding down?', emotion: 'friendly', energy: 'calm', speed: 0.9 },
        { text: 'Hey.', emotion: 'friendly', energy: 'calm', speed: 0.9 },
      ],
      lateNight: [
        { text: 'Hey.', emotion: 'friendly', energy: 'calm', speed: 0.88, volume: 0.92 },
        { text: 'Night owl, huh?', emotion: 'friendly', energy: 'calm', speed: 0.88, volume: 0.9 },
        {
          text: '...hey.',
          emotion: 'friendly',
          energy: 'calm',
          speed: 0.85,
          volume: 0.9,
          halfStarted: true,
        },
      ],
    },
    middles: {
      neutral: [
        "What's on your mind?",
        'How can I help?',
        'What are we working on today?',
        "What's happening?",
      ],
      hadHardTime: ['How are you doing?', "Checking in—how's it going?", 'How are you?'],
      lateNight: ["Can't sleep?", "What's keeping you up?", "What's on your mind?"],
      returningAfterLongTime: ['Glad you came back!', "I've missed our chats.", 'Hey, stranger!'],
    },
    options: {
      defaultEmotion: 'friendly',
      nameChance: 0.3,
      breathChance: 0.25,
      landingDuration: { min: 380, max: 520 },
    },
  },
  'jordan-taylor': {
    openers: {
      earlyMorning: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Oh!', emotion: 'surprised', energy: 'warm', speed: 0.95, halfStarted: true },
        { text: 'Oh— hey!', emotion: 'happy', energy: 'warm', speed: 0.95, halfStarted: true },
      ],
      morning: [
        { text: 'Hey!', emotion: 'happy', energy: 'energetic', speed: 1.0 },
        { text: 'Jordan here!', emotion: 'happy', energy: 'energetic', speed: 0.98 },
        {
          text: 'Oh— hey!',
          emotion: 'surprised',
          energy: 'energetic',
          speed: 0.98,
          halfStarted: true,
        },
      ],
      afternoon: [
        { text: 'Hey!', emotion: 'happy', energy: 'energetic', speed: 1.0 },
        {
          text: 'Oh, hey!',
          emotion: 'surprised',
          energy: 'energetic',
          speed: 0.98,
          halfStarted: true,
        },
        { text: 'Hey there!', emotion: 'happy', energy: 'energetic', speed: 0.98 },
      ],
      evening: [
        { text: 'Hey!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Perfect timing!', emotion: 'happy', energy: 'warm', speed: 0.95 },
        { text: 'Oh— hey!', emotion: 'happy', energy: 'warm', speed: 0.95, halfStarted: true },
      ],
      lateNight: [
        { text: 'Hey.', emotion: 'affectionate', energy: 'calm', speed: 0.88, volume: 0.92 },
        {
          text: 'Late night planning?',
          emotion: 'curious',
          energy: 'calm',
          speed: 0.88,
          volume: 0.9,
        },
        {
          text: '...hey.',
          emotion: 'affectionate',
          energy: 'calm',
          speed: 0.85,
          volume: 0.9,
          halfStarted: true,
        },
      ],
    },
    middles: {
      neutral: ['What are we planning?', "What's happening?", 'Tell me everything!', "What's up?"],
      hadHardTime: ["What's going on?", 'How can I help?', 'Everything okay?'],
      lateNight: ['Big event coming up?', "What's on your mind?"],
      returningAfterLongTime: [
        'We have so much to catch up on!',
        'What have I missed?',
        "It's been too long!",
      ],
    },
    options: {
      defaultEmotion: 'happy',
      nameChance: 0.35,
      breathChance: 0.15,
      landingDuration: { min: 320, max: 450 },
    },
  },
};
