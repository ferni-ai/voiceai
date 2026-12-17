/**
 * Growth and planning test scenarios: research, life planning, wisdom, career, and decisions.
 *
 * @module cli/commands/synthetic-e2e/scenarios-growth
 */

import type { SyntheticTestCase } from './types.js';

export const RESEARCH_TESTS: SyntheticTestCase[] = [
  {
    id: 'research-stock-quote',
    category: 'research',
    probe: "What's Apple stock at right now?",
    expectedTool: 'getStockQuote',
    critical: true,
    description: 'Get stock quote',
  },
  {
    id: 'research-stock-price',
    category: 'research',
    probe: 'Check the price of Tesla',
    expectedTool: 'getStockQuote',
    critical: false,
    description: 'Check stock price',
  },
  {
    id: 'research-portfolio',
    category: 'research',
    probe: "How's my investment portfolio doing?",
    expectedTool: 'analyzePortfolio',
    critical: true,
    description: 'Analyze portfolio',
  },
  {
    id: 'research-investments',
    category: 'research',
    probe: 'Analyze my investment performance this year',
    expectedTool: 'analyzePortfolio',
    critical: false,
    description: 'Portfolio performance analysis',
  },
];

export const LIFEPLANNING_TESTS: SyntheticTestCase[] = [
  {
    id: 'life-set-goal',
    category: 'lifeplanning',
    probe: 'Use setLifeGoal to add learning Spanish as one of my formal life goals for this year',
    expectedTool: 'setLifeGoal',
    allowedTools: ['handoffToJordan', 'rememberAboutUser'],
    critical: true,
    description: 'Set life goal (or handoff to Jordan who handles life planning)',
  },
  {
    id: 'life-bucket-list',
    category: 'lifeplanning',
    probe: 'Add visiting Japan to my bucket list',
    expectedTool: 'setLifeGoal',
    critical: false,
    description: 'Add bucket list item',
  },
  {
    id: 'life-plan-birthday',
    category: 'lifeplanning',
    probe:
      'You MUST call planEvent to start planning my 40th birthday party next month. I need venue, guests, and activities organized.',
    expectedTool: 'planEvent',
    allowedTools: ['handoffToJordan', 'createMilestone'],
    critical: true,
    description: 'Plan birthday celebration (planEvent or handoff to Jordan)',
  },
  {
    id: 'life-plan-anniversary',
    category: 'lifeplanning',
    probe:
      'Plan an event: I need to organize a surprise anniversary dinner for my parents on Saturday',
    expectedTool: 'planEvent',
    critical: false,
    description: 'Plan anniversary event',
  },
];

export const WISDOM_TESTS: SyntheticTestCase[] = [
  {
    id: 'wisdom-quote-request',
    category: 'wisdom',
    probe: 'Share some wisdom about dealing with change',
    expectedTool: 'getWisdom',
    critical: true,
    description: 'Request wisdom/quote',
  },
  {
    id: 'wisdom-stoic-guidance',
    category: 'wisdom',
    probe: 'Look up stoic wisdom and quotes about handling stress and anxiety for me',
    expectedTool: 'getWisdom',
    critical: false,
    description: 'Stoic wisdom request',
  },
  {
    id: 'wisdom-values-exploration',
    category: 'wisdom',
    probe: 'Help me understand what I truly value in life',
    expectedTool: 'exploreValues',
    critical: true,
    description: 'Explore values',
  },
  {
    id: 'wisdom-priorities',
    category: 'wisdom',
    probe: "I feel lost about what's important to me",
    expectedTool: 'exploreValues',
    critical: false,
    description: 'Clarify priorities',
  },
];

export const CAREER_TESTS: SyntheticTestCase[] = [
  {
    id: 'career-interview-prep',
    category: 'career',
    probe: 'Help me prepare for my job interview next week at Google',
    expectedTool: 'prepareInterview',
    critical: true,
    description: 'Interview preparation',
  },
  {
    id: 'career-practice-questions',
    category: 'career',
    probe: 'Prepare me for an interview: give me practice questions for a software engineer role',
    expectedTool: 'prepareInterview',
    critical: false,
    description: 'Practice interview',
  },
  {
    id: 'career-resume-update',
    category: 'career',
    probe:
      'Help me update my resume with my new job title and responsibilities as Senior Developer',
    expectedTool: 'updateResume',
    critical: true,
    description: 'Resume update',
  },
  {
    id: 'career-job-search',
    category: 'career',
    probe: "I'm looking for a new job",
    expectedTool: 'updateResume',
    critical: false,
    description: 'Job search help',
  },
];

export const DECISIONS_TESTS: SyntheticTestCase[] = [
  {
    id: 'decisions-choose-between',
    category: 'decisions',
    probe: "I can't decide between staying at my job or taking the new offer",
    expectedTool: 'analyzeDecision',
    critical: true,
    description: 'Help with major decision',
  },
  {
    id: 'decisions-think-through',
    category: 'decisions',
    probe: 'Help me think through whether to move to a new city',
    expectedTool: 'analyzeDecision',
    critical: false,
    description: 'Analyze life decision',
  },
  {
    id: 'decisions-should-i',
    category: 'decisions',
    probe: 'Help me decide whether to go back to school or keep working',
    expectedTool: 'analyzeDecision',
    critical: true,
    description: 'Career/education decision',
  },
];
