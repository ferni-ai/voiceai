/**
 * Productivity, finance, research, and life planning tool declarations.
 *
 * @module cli/commands/synthetic-e2e/tools-productivity
 */

import type { SimpleFunctionDeclaration } from './types.js';

export const PRODUCTIVITY_TOOLS: SimpleFunctionDeclaration[] = [
  // Calendar tools (Alex domain)
  {
    name: 'checkCalendar',
    description: `Check user's calendar for availability, upcoming events, or schedule.
Use when user asks about:
- "What's on my calendar?"
- "Am I free on Tuesday?"
- "What do I have coming up?"
- "Check my schedule"`,
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Date to check (e.g., "tomorrow", "next week")' },
        query: { type: 'string', description: 'What to look for' },
      },
    },
  },
  {
    name: 'scheduleEvent',
    description: `Schedule a new event on user's calendar.
Use when user wants to:
- "Schedule a meeting"
- "Add to my calendar"
- "Book time for X"`,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Event title' },
        date: { type: 'string', description: 'Date/time for event' },
        duration: { type: 'string', description: 'How long' },
      },
      required: ['title', 'date'],
    },
  },
  // Communication tools (Alex domain)
  {
    name: 'draftEmail',
    description: `Draft an email for the user.
Use when user wants to:
- "Write an email to..."
- "Help me draft a message"
- "Compose an email about..."`,
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Recipient' },
        subject: { type: 'string', description: 'Email subject' },
        context: { type: 'string', description: 'What the email should say' },
      },
      required: ['to', 'context'],
    },
  },
  {
    name: 'sendSMS',
    description: `Send a text message.
Use when user wants to:
- "Text my mom"
- "Send a message to..."
- "SMS [person] about..."`,
    parameters: {
      type: 'object',
      properties: {
        recipient: { type: 'string', description: 'Who to text' },
        message: { type: 'string', description: 'Message content' },
      },
      required: ['recipient', 'message'],
    },
  },
  // Habits tools (Maya domain)
  {
    name: 'trackHabit',
    description: `Track or log a habit completion.
Use when user says:
- "I did my workout"
- "Log my meditation"
- "Mark my habit as done"
- "I completed my morning routine"`,
    parameters: {
      type: 'object',
      properties: {
        habit: { type: 'string', description: 'Which habit was completed' },
        notes: { type: 'string', description: 'Optional notes' },
      },
      required: ['habit'],
    },
  },
  {
    name: 'getHabitStreak',
    description: `Get habit streak and progress.
Use when user asks:
- "How's my streak?"
- "How many days have I meditated?"
- "Show my habit progress"`,
    parameters: {
      type: 'object',
      properties: {
        habit: { type: 'string', description: 'Which habit to check' },
      },
    },
  },
  {
    name: 'createHabit',
    description: `Create a new habit to track.
Use when user wants to:
- "I want to start meditating daily"
- "Help me build a reading habit"
- "Create a workout routine"`,
    parameters: {
      type: 'object',
      properties: {
        habitName: { type: 'string', description: 'Name of the habit' },
        frequency: { type: 'string', description: 'How often: daily, weekly, etc.' },
        reminder: { type: 'string', description: 'When to remind' },
      },
      required: ['habitName'],
    },
  },
  // Finance tools (Maya domain)
  {
    name: 'checkBudget',
    description: `Check budget status and spending.
Use when user asks:
- "How's my budget?"
- "How much have I spent this month?"
- "Am I on track with spending?"`,
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Budget category to check' },
        period: { type: 'string', description: 'Time period' },
      },
    },
  },
  {
    name: 'logExpense',
    description: `Log an expense or purchase.
Use when user says:
- "I spent $50 on groceries"
- "Log my coffee purchase"
- "I bought..."`,
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Amount spent' },
        category: { type: 'string', description: 'Spending category' },
        description: { type: 'string', description: 'What was purchased' },
      },
      required: ['amount', 'description'],
    },
  },
  // Research tools (Peter domain)
  {
    name: 'getStockQuote',
    description: `Get current stock price and market data.
Use when user asks:
- "What's Apple stock at?"
- "Check TSLA price"
- "How's the market doing?"`,
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Stock ticker symbol' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'analyzePortfolio',
    description: `Analyze investment portfolio performance.
Use when user asks:
- "How's my portfolio doing?"
- "Analyze my investments"
- "Portfolio performance"`,
    parameters: {
      type: 'object',
      properties: {
        timeframe: { type: 'string', description: 'Analysis period' },
      },
    },
  },
  // Life Planning tools (Jordan domain)
  {
    name: 'setLifeGoal',
    description: `Set or update a life goal or milestone.
Use when user wants to:
- "I want to travel to Japan"
- "My goal is to learn Spanish"
- "Add to my bucket list"`,
    parameters: {
      type: 'object',
      properties: {
        goal: { type: 'string', description: 'The goal or milestone' },
        targetDate: { type: 'string', description: 'When to achieve it' },
        category: { type: 'string', description: 'Category: career, travel, personal, etc.' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'planEvent',
    description: `Plan a celebration or life event.
Use when user wants to:
- "Help me plan my birthday party"
- "I want to organize a surprise for..."
- "Plan my anniversary celebration"`,
    parameters: {
      type: 'object',
      properties: {
        eventType: { type: 'string', description: 'Type of event' },
        date: { type: 'string', description: 'Event date' },
        details: { type: 'string', description: 'Event details' },
      },
      required: ['eventType'],
    },
  },
];
