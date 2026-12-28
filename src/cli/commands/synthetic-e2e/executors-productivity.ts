/**
 * Productivity, finance, research, and life planning tool executors.
 *
 * @module cli/commands/synthetic-e2e/executors-productivity
 */

import type { ToolExecutor } from './types.js';

export function registerCalendarAndCommExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('checkCalendar', {
    name: 'checkCalendar',
    execute: (args) =>
      Promise.resolve({
        date: (args.date as string | undefined) || 'today',
        events: [
          { title: 'Team Meeting', time: '10:00 AM' },
          { title: 'Lunch with Sarah', time: '12:30 PM' },
        ],
        available: true,
        simulated: true,
      }),
  });

  executors.set('scheduleEvent', {
    name: 'scheduleEvent',
    execute: (args) =>
      Promise.resolve({
        scheduled: true,
        title: args.title,
        date: args.date,
        duration: (args.duration as string | undefined) || '1 hour',
        simulated: true,
      }),
  });

  executors.set('draftEmail', {
    name: 'draftEmail',
    execute: (args) =>
      Promise.resolve({
        drafted: true,
        to: args.to,
        subject: (args.subject as string | undefined) || 'No subject',
        body: `Draft email about: ${String(args.context)}`,
        simulated: true,
      }),
  });

  executors.set('sendSMS', {
    name: 'sendSMS',
    execute: (args) =>
      Promise.resolve({
        sent: true,
        recipient: args.recipient,
        message: args.message,
        simulated: true,
      }),
  });
}

export function registerHabitsAndFinanceExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('trackHabit', {
    name: 'trackHabit',
    execute: (args) =>
      Promise.resolve({
        tracked: true,
        habit: args.habit,
        notes: args.notes,
        timestamp: new Date().toISOString(),
        simulated: true,
      }),
  });

  executors.set('getHabitStreak', {
    name: 'getHabitStreak',
    execute: (args) =>
      Promise.resolve({
        habit: (args.habit as string | undefined) || 'general',
        currentStreak: 7,
        longestStreak: 14,
        completedToday: true,
        simulated: true,
      }),
  });

  executors.set('createHabit', {
    name: 'createHabit',
    execute: (args) =>
      Promise.resolve({
        created: true,
        habitName: args.habitName,
        frequency: (args.frequency as string | undefined) || 'daily',
        reminder: args.reminder,
        simulated: true,
      }),
  });

  executors.set('checkBudget', {
    name: 'checkBudget',
    execute: (args) =>
      Promise.resolve({
        category: (args.category as string | undefined) || 'overall',
        period: (args.period as string | undefined) || 'this month',
        spent: 1500,
        budget: 2000,
        remaining: 500,
        onTrack: true,
        simulated: true,
      }),
  });

  executors.set('logExpense', {
    name: 'logExpense',
    execute: (args) =>
      Promise.resolve({
        logged: true,
        amount: args.amount,
        category: (args.category as string | undefined) || 'general',
        description: args.description,
        timestamp: new Date().toISOString(),
        simulated: true,
      }),
  });
}

export function registerResearchAndLifeExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('getStockQuote', {
    name: 'getStockQuote',
    execute: (args) =>
      Promise.resolve({
        symbol: args.symbol,
        price: 175.5,
        change: 2.35,
        changePercent: 1.36,
        marketCap: '2.8T',
        simulated: true,
      }),
  });

  executors.set('analyzePortfolio', {
    name: 'analyzePortfolio',
    execute: (args) =>
      Promise.resolve({
        timeframe: (args.timeframe as string | undefined) || 'YTD',
        totalValue: 50000,
        gainLoss: 5000,
        gainLossPercent: 11.1,
        topPerformers: ['AAPL', 'MSFT'],
        simulated: true,
      }),
  });

  executors.set('setLifeGoal', {
    name: 'setLifeGoal',
    execute: (args) =>
      Promise.resolve({
        set: true,
        goal: args.goal,
        targetDate: args.targetDate,
        category: (args.category as string | undefined) || 'personal',
        simulated: true,
      }),
  });

  executors.set('planEvent', {
    name: 'planEvent',
    execute: (args) =>
      Promise.resolve({
        planning: true,
        eventType: args.eventType,
        date: args.date,
        details: args.details,
        suggestions: ['Create guest list', 'Choose venue', 'Plan menu'],
        simulated: true,
      }),
  });
}
