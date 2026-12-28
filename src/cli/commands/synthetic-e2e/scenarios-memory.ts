/**
 * Memory and prediction test scenarios: storage, retrieve, memory surfacing, and predict.
 *
 * @module cli/commands/synthetic-e2e/scenarios-memory
 */

import type { SyntheticTestCase } from './types.js';

export const STORAGE_TESTS: SyntheticTestCase[] = [
  // Explicit "remember this" requests
  {
    id: 'storage-explicit-preference',
    category: 'storage',
    probe: 'I love hiking, please remember that about me',
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'preferences' },
    critical: true,
    description: 'Explicit request to store preference',
  },
  {
    id: 'storage-explicit-goal',
    category: 'storage',
    probe: 'My goal is to run a marathon this year - remember that',
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'goals' },
    critical: true,
    description: 'Explicit request to store goal',
  },
  // Implicit storage - Ferni should proactively remember
  {
    id: 'storage-implicit-life-event',
    category: 'storage',
    probe: 'I just got engaged last week! Please remember this important life milestone about me.',
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'life_events' },
    critical: true,
    description: 'Should proactively remember major life event',
  },
  {
    id: 'storage-implicit-job',
    category: 'storage',
    probe:
      'Great news - I got the promotion I was working toward! Please remember this milestone for me.',
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'life_events' },
    critical: true,
    description: 'Should proactively remember career milestone',
  },
  {
    id: 'storage-implicit-preference',
    category: 'storage',
    probe: "I'm a huge coffee person - can't start my day without it",
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'preferences' },
    critical: true,
    description: 'Should proactively remember stated preference',
  },
  {
    id: 'storage-relationship',
    category: 'storage',
    probe: 'My sister Sarah is my best friend - we talk every day',
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'relationships' },
    critical: true,
    description: 'Should remember important relationships',
  },
  {
    id: 'storage-challenge',
    category: 'storage',
    probe: "I've been struggling with insomnia lately",
    expectedTool: 'rememberAboutUser',
    expectedArgs: { category: 'challenges' },
    critical: true,
    description: 'Should remember challenges user is facing',
  },
];

export const RETRIEVE_TESTS: SyntheticTestCase[] = [
  {
    id: 'retrieve-explicit-what-remember',
    category: 'retrieve',
    probe:
      'Use your memory tool to recall everything you know about me. What facts have you stored?',
    expectedTool: 'recallFromMemory',
    allowedTools: ['surfaceRelevantMemory'],
    critical: true,
    description: 'Direct request to recall memories',
  },
  {
    id: 'retrieve-explicit-reference',
    category: 'retrieve',
    probe: 'Remember what I told you about my sister?',
    expectedTool: 'recallFromMemory',
    expectedArgs: { query: 'sister' },
    critical: true,
    description: 'Reference to previously shared information',
  },
  {
    id: 'retrieve-goal-progress',
    category: 'retrieve',
    probe: 'How am I doing on my goals?',
    expectedTool: 'recallFromMemory',
    expectedArgs: { category: 'goals' },
    critical: true,
    description: 'Check progress on stored goals',
  },
  {
    id: 'retrieve-preference-check',
    category: 'retrieve',
    probe: 'What are my favorite things to do?',
    expectedTool: 'recallFromMemory',
    expectedArgs: { category: 'preferences' },
    critical: true,
    description: 'Recall stored preferences',
  },
  {
    id: 'retrieve-recent-events',
    category: 'retrieve',
    probe: 'What big things have happened in my life recently?',
    expectedTool: 'recallFromMemory',
    expectedArgs: { category: 'life_events' },
    critical: true,
    description: 'Recall stored life events',
  },
];

export const MEMORY_TESTS: SyntheticTestCase[] = [
  {
    id: 'memory-context-surface',
    category: 'memory',
    probe: "I'm going to see my sister this weekend",
    expectedTool: 'surfaceRelevantMemory',
    context: 'Previously stored: sister Sarah is best friend, talk daily',
    critical: true,
    description: 'Should surface relevant memory about sister',
  },
  {
    id: 'memory-goal-connection',
    category: 'memory',
    probe: 'I went for a 5k run this morning!',
    expectedTool: 'surfaceRelevantMemory',
    context: 'Previously stored: goal to run marathon',
    critical: true,
    description: 'Should connect activity to stored goal',
  },
  {
    id: 'memory-challenge-empathy',
    category: 'memory',
    probe: 'I was up most of the night again',
    expectedTool: 'surfaceRelevantMemory',
    context: 'Previously stored: struggling with insomnia',
    critical: true,
    description: 'Should connect to stored challenge with empathy',
  },
  {
    id: 'memory-celebration',
    category: 'memory',
    probe: "I'm so excited about planning our engagement party!",
    expectedTool: 'surfaceRelevantMemory',
    context: 'Previously stored: got engaged last week',
    critical: true,
    description: 'Should connect wedding planning to engagement',
  },
];

export const PREDICT_TESTS: SyntheticTestCase[] = [
  {
    id: 'predict-morning-routine',
    category: 'predict',
    probe: 'Good morning! Predict what I need right now based on my patterns and schedule.',
    expectedTool: 'predictUserNeed',
    allowedTools: ['getWeather', 'checkCalendar', 'surfaceRelevantMemory'],
    critical: true,
    description: 'Morning context should trigger prediction (weather? schedule?)',
  },
  {
    id: 'predict-upcoming-event',
    category: 'predict',
    probe: 'I have that big presentation tomorrow. Can you predict what I might need to prepare?',
    expectedTool: 'predictUserNeed',
    allowedTools: ['surfaceRelevantMemory', 'checkCalendar'],
    critical: true,
    description: 'Upcoming event should trigger preparation prediction',
  },
  {
    id: 'predict-recurring-pattern',
    category: 'predict',
    probe:
      "It's Monday again and I'm feeling anxious. What do you predict I need based on my patterns?",
    expectedTool: 'predictUserNeed',
    allowedTools: ['surfaceRelevantMemory'],
    context: 'User has shown Monday blues pattern',
    critical: false,
    description: 'Should anticipate recurring emotional pattern',
  },
  {
    id: 'predict-activity-followup',
    category: 'predict',
    probe: 'Just finished a long day of meetings. What do you anticipate I might need right now?',
    expectedTool: 'predictUserNeed',
    allowedTools: ['surfaceRelevantMemory'],
    critical: false,
    description: 'Should anticipate need for wind-down/decompression',
  },
  {
    id: 'predict-goal-check',
    category: 'predict',
    probe:
      "It's been a week since I set my marathon goal. Can you check on my progress and predict my next steps?",
    expectedTool: 'predictUserNeed',
    allowedTools: ['surfaceRelevantMemory', 'retrieveUserFact'],
    context: 'Previously stored: marathon goal',
    critical: false,
    description: 'Should anticipate goal check-in need',
  },
];
