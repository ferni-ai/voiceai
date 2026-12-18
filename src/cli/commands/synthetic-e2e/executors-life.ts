/**
 * Wisdom, contacts, telephony, health, home, care, career, and decision tool executors.
 *
 * @module cli/commands/synthetic-e2e/executors-life
 */

import type { ToolExecutor } from './types.js';

export function registerSocialExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('getWisdom', {
    name: 'getWisdom',
    execute: (args) =>
      Promise.resolve({
        topic: args.topic,
        tradition: (args.tradition as string | undefined) || 'general',
        wisdom: 'The only constant in life is change.',
        source: 'Heraclitus',
        simulated: true,
      }),
  });

  executors.set('exploreValues', {
    name: 'exploreValues',
    execute: (args) =>
      Promise.resolve({
        context: args.context,
        valuesToExplore: ['authenticity', 'connection', 'growth', 'purpose'],
        questions: ['What brings you the most joy?', 'What would you regret not doing?'],
        simulated: true,
      }),
  });

  executors.set('lookupContact', {
    name: 'lookupContact',
    execute: (args) =>
      Promise.resolve({
        found: true,
        name: args.name,
        infoType: args.infoType,
        info: args.infoType === 'phone' ? '555-1234' : 'March 15',
        simulated: true,
      }),
  });

  executors.set('addContact', {
    name: 'addContact',
    execute: (args) =>
      Promise.resolve({
        added: true,
        name: args.name,
        info: args.info,
        simulated: true,
      }),
  });

  executors.set('makeCall', {
    name: 'makeCall',
    execute: (args) =>
      Promise.resolve({
        calling: true,
        recipient: args.recipient,
        reason: args.reason,
        simulated: true,
      }),
  });

  executors.set('scheduleCallback', {
    name: 'scheduleCallback',
    execute: (args) =>
      Promise.resolve({
        scheduled: true,
        recipient: args.recipient,
        when: args.when,
        simulated: true,
      }),
  });
}

export function registerWellnessAndHomeExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('logMedication', {
    name: 'logMedication',
    execute: (args) =>
      Promise.resolve({
        logged: true,
        medication: args.medication,
        dosage: args.dosage,
        timestamp: new Date().toISOString(),
        simulated: true,
      }),
  });

  executors.set('trackHealth', {
    name: 'trackHealth',
    execute: (args) =>
      Promise.resolve({
        tracked: true,
        metric: args.metric,
        value: args.value,
        timestamp: new Date().toISOString(),
        simulated: true,
      }),
  });

  executors.set('controlSmartHome', {
    name: 'controlSmartHome',
    execute: (args) =>
      Promise.resolve({
        executed: true,
        device: args.device,
        action: args.action,
        value: args.value,
        simulated: true,
      }),
  });

  executors.set('addHomeTask', {
    name: 'addHomeTask',
    execute: (args) =>
      Promise.resolve({
        added: true,
        task: args.task,
        priority: (args.priority as string | undefined) || 'medium',
        dueDate: args.dueDate,
        simulated: true,
      }),
  });

  executors.set('supportGrief', {
    name: 'supportGrief',
    execute: (args) =>
      Promise.resolve({
        supporting: true,
        lossType: args.lossType,
        stage: args.stage,
        resources: ['Grief counseling', 'Support groups', 'Self-care practices'],
        simulated: true,
      }),
  });
}

export function registerCoachingExecutors(executors: Map<string, ToolExecutor>): void {
  executors.set('prepareInterview', {
    name: 'prepareInterview',
    execute: (args) =>
      Promise.resolve({
        preparing: true,
        company: args.company,
        role: args.role,
        interviewType: (args.interviewType as string | undefined) || 'general',
        tips: ['Research the company', 'Prepare STAR stories', 'Practice common questions'],
        simulated: true,
      }),
  });

  executors.set('updateResume', {
    name: 'updateResume',
    execute: (args) =>
      Promise.resolve({
        helping: true,
        focus: args.focus,
        suggestions: ['Update recent experience', 'Quantify achievements', 'Tailor to role'],
        simulated: true,
      }),
  });

  executors.set('analyzeDecision', {
    name: 'analyzeDecision',
    execute: (args) =>
      Promise.resolve({
        analyzing: true,
        decision: args.decision,
        options: args.options,
        criteria: args.criteria,
        framework: 'pros/cons + values alignment',
        simulated: true,
      }),
  });
}
