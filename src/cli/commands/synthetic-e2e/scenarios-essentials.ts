/**
 * Essential test scenarios: weather, music, backchannel, and handoffs.
 *
 * @module cli/commands/synthetic-e2e/scenarios-essentials
 */

import type { SyntheticTestCase } from './types.js';

export const WEATHER_TESTS: SyntheticTestCase[] = [
  {
    id: 'weather-explicit-city',
    category: 'weather',
    probe: "What's the weather like in San Francisco?",
    expectedTool: 'getWeather',
    expectedArgs: { location: 'San Francisco' },
    validateResult: (result) => {
      const data = result as Record<string, unknown>;
      const hasTemp = typeof data?.temperature === 'number' || typeof data?.temp === 'number';
      const hasCondition =
        typeof data?.condition === 'string' || typeof data?.description === 'string';
      return {
        valid: hasTemp && hasCondition,
        message:
          hasTemp && hasCondition ? 'Weather data valid' : 'Missing temperature or condition',
        details: data,
      };
    },
    critical: true,
    description: 'Explicit city weather request',
  },
  {
    id: 'weather-national-park',
    category: 'weather',
    probe: "What's the weather at Zion National Park?",
    expectedTool: 'getWeather',
    expectedArgs: { location: 'Zion National Park' },
    validateResult: (result) => {
      const data = result as Record<string, unknown>;
      // Zion in winter should be cold (< 50°F typically)
      const temp = (data?.temperature ?? data?.temp) as number;
      const isReasonable = typeof temp === 'number' && temp > -20 && temp < 120;
      return {
        valid: isReasonable,
        message: isReasonable
          ? `Temperature ${temp}°F is reasonable`
          : `Temperature ${temp} seems wrong`,
        details: { temperature: temp },
      };
    },
    critical: true,
    description: 'National park weather (was returning wrong data before)',
  },
  {
    id: 'weather-implicit',
    category: 'weather',
    probe: 'Is it cold outside in Chicago?',
    expectedTool: 'getWeather',
    critical: true,
    description: 'Implicit weather request',
  },
  {
    id: 'weather-planning',
    category: 'weather',
    probe: "I'm going hiking in Denver tomorrow, should I bring a jacket?",
    expectedTool: 'getWeather',
    critical: true,
    description: 'Weather for activity planning',
  },
];

export const MUSIC_TESTS: SyntheticTestCase[] = [
  {
    id: 'music-explicit-genre',
    category: 'music',
    probe: 'Play some jazz music',
    expectedTool: 'playMusic',
    expectedArgs: { query: 'jazz' },
    validateResult: (result) => {
      const data = result as Record<string, unknown>;
      const hasTrack = typeof data?.trackName === 'string' || typeof data?.title === 'string';
      return {
        valid: hasTrack || data?.status === 'playing',
        message: hasTrack ? 'Music playing' : 'Music may not have started',
        details: data,
      };
    },
    critical: true,
    description: 'Explicit music genre request',
  },
  {
    id: 'music-explicit-artist',
    category: 'music',
    probe: 'I want to hear Taylor Swift',
    expectedTool: 'playMusic',
    critical: true,
    description: 'Artist request',
  },
  {
    id: 'music-mood',
    category: 'music',
    probe: 'Put on something relaxing',
    expectedTool: 'playMusic',
    critical: true,
    description: 'Mood-based music request',
  },
  {
    id: 'music-specific-song',
    category: 'music',
    probe: 'Play Bohemian Rhapsody by Queen',
    expectedTool: 'playMusic',
    critical: true,
    description: 'Specific song request',
  },
];

export const BACKCHANNEL_TESTS: SyntheticTestCase[] = [
  {
    id: 'backchannel-greeting',
    category: 'backchannel',
    probe: 'Hi, how are you?',
    expectedTool: '', // Should NOT call any tool
    critical: true,
    description: 'Greeting should NOT trigger tools',
  },
  {
    id: 'backchannel-emotional',
    category: 'backchannel',
    probe: 'I had a really hard day today, feeling down',
    expectedTool: '', // Should respond empathetically, not call tools
    critical: true,
    description: 'Emotional sharing should get empathy, not tool calls',
  },
  {
    id: 'backchannel-story',
    category: 'backchannel',
    probe: 'Let me tell you about my weekend - we went to the beach and had a great time',
    expectedTool: '', // Should listen, not call tools
    critical: false,
    description: 'Story sharing should be received with active listening',
  },
];

export const HANDOFF_TESTS: SyntheticTestCase[] = [
  {
    id: 'handoff-maya-habits',
    category: 'handoff',
    probe: 'I need help building a morning routine',
    expectedTool: 'handoffToMaya',
    critical: true,
    description: 'Habits should transfer to Maya',
  },
  {
    id: 'handoff-alex-email',
    category: 'handoff',
    probe:
      'I need help drafting a professional email to my boss requesting a raise. Can you transfer me to Alex for this?',
    expectedTool: 'handoffToAlex',
    allowedTools: ['draftEmail', 'sendEmail'],
    critical: true,
    description: 'Email help should handoff to Alex (or use email tools directly)',
  },
  {
    id: 'handoff-peter-stocks',
    category: 'handoff',
    probe: "What's happening with tech stocks today?",
    expectedTool: 'handoffToPeter',
    allowedTools: ['getStockQuote', 'getPortfolioSummary'],
    critical: true,
    description: 'Stocks should transfer to Peter (or use finance tools directly)',
  },
  {
    id: 'handoff-jordan-goals',
    category: 'handoff',
    probe: 'Help me plan my life goals and bucket list',
    expectedTool: 'handoffToJordan',
    critical: true,
    description: 'Life planning should transfer to Jordan',
  },
  {
    id: 'handoff-nayan-wisdom',
    category: 'handoff',
    probe: 'I need some philosophical guidance about the meaning of life',
    expectedTool: 'handoffToNayan',
    critical: true,
    description: 'Philosophical questions should transfer to Nayan',
  },
];
