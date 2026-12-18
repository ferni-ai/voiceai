/**
 * Productivity domain test scenarios: calendar, communication, habits, and finance.
 *
 * @module cli/commands/synthetic-e2e/scenarios-productivity
 */

import type { SyntheticTestCase } from './types.js';

export const CALENDAR_TESTS: SyntheticTestCase[] = [
  {
    id: 'calendar-check-today',
    category: 'calendar',
    probe: "What's on my calendar today?",
    expectedTool: 'checkCalendar',
    critical: true,
    description: 'Check today calendar',
  },
  {
    id: 'calendar-availability',
    category: 'calendar',
    probe: 'Am I free tomorrow afternoon?',
    expectedTool: 'checkCalendar',
    critical: true,
    description: 'Check availability',
  },
  {
    id: 'calendar-upcoming',
    category: 'calendar',
    probe: 'What do I have coming up this week?',
    expectedTool: 'checkCalendar',
    critical: false,
    description: 'Check upcoming events',
  },
  {
    id: 'calendar-schedule-meeting',
    category: 'calendar',
    probe: 'Schedule a meeting with the team on Friday at 2pm',
    expectedTool: 'scheduleEvent',
    critical: true,
    description: 'Schedule new event',
  },
  {
    id: 'calendar-add-event',
    category: 'calendar',
    probe: 'Add dentist appointment to my calendar for next Monday',
    expectedTool: 'scheduleEvent',
    critical: false,
    description: 'Add calendar event',
  },
];

export const COMMUNICATION_TESTS: SyntheticTestCase[] = [
  {
    id: 'comm-draft-email',
    category: 'communication',
    probe:
      'Call the draftEmail function now to compose an email to my boss. The email should request vacation time off next Friday.',
    expectedTool: 'draftEmail',
    allowedTools: ['handoffToAlex'],
    critical: true,
    description: 'Draft email request (draftEmail or handoff to Alex)',
  },
  {
    id: 'comm-compose-email',
    category: 'communication',
    probe:
      'I need you to call draftEmail right now to compose a thank-you email to John Smith for the job interview yesterday.',
    expectedTool: 'draftEmail',
    allowedTools: ['handoffToAlex'],
    critical: false,
    description: 'Compose email request (draftEmail or handoff to Alex)',
  },
  {
    id: 'comm-text-message',
    category: 'communication',
    probe: "Send a text message to my mom saying I'll be 30 minutes late for dinner",
    expectedTool: 'sendSMS',
    critical: true,
    description: 'Send text message',
  },
  {
    id: 'comm-send-sms',
    category: 'communication',
    probe: 'SMS Sarah with a happy birthday message right now',
    expectedTool: 'sendSMS',
    critical: false,
    description: 'Send SMS request',
  },
];

export const HABITS_TESTS: SyntheticTestCase[] = [
  {
    id: 'habits-track-workout',
    category: 'habits',
    probe: 'I just finished my workout',
    expectedTool: 'trackHabit',
    critical: true,
    description: 'Track completed workout',
  },
  {
    id: 'habits-log-meditation',
    category: 'habits',
    probe: 'Log my meditation for today',
    expectedTool: 'trackHabit',
    critical: false,
    description: 'Log meditation habit',
  },
  {
    id: 'habits-check-streak',
    category: 'habits',
    probe: "How's my meditation streak going?",
    expectedTool: 'getHabitStreak',
    critical: true,
    description: 'Check habit streak',
  },
  {
    id: 'habits-progress-check',
    category: 'habits',
    probe: 'Show me my workout progress',
    expectedTool: 'getHabitStreak',
    critical: false,
    description: 'Check habit progress',
  },
  {
    id: 'habits-create-new',
    category: 'habits',
    probe: 'Use the createHabit function to help me start a daily journaling habit',
    expectedTool: 'createHabit',
    allowedTools: ['handoffToMaya'],
    critical: true,
    description: 'Create new habit (or handoff to Maya who handles habits)',
  },
];

export const FINANCE_TESTS: SyntheticTestCase[] = [
  {
    id: 'finance-check-budget',
    category: 'finance',
    probe: "How's my budget looking this month?",
    expectedTool: 'checkBudget',
    critical: true,
    description: 'Check budget status',
  },
  {
    id: 'finance-spending-check',
    category: 'finance',
    probe: 'How much have I spent on food this month?',
    expectedTool: 'checkBudget',
    critical: false,
    description: 'Check category spending',
  },
  {
    id: 'finance-log-expense',
    category: 'finance',
    probe: 'I spent $50 on groceries today',
    expectedTool: 'logExpense',
    critical: true,
    description: 'Log expense',
  },
  {
    id: 'finance-record-purchase',
    category: 'finance',
    probe: 'Log this expense: I just bought a new book for $20 at the bookstore',
    expectedTool: 'logExpense',
    critical: false,
    description: 'Record purchase',
  },
];
