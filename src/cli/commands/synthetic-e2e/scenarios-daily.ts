/**
 * Daily life and personal support test scenarios: contacts, telephony, health, home, and care.
 *
 * @module cli/commands/synthetic-e2e/scenarios-daily
 */

import type { SyntheticTestCase } from './types.js';

export const CONTACTS_TESTS: SyntheticTestCase[] = [
  {
    id: 'contacts-lookup-phone',
    category: 'contacts',
    probe: "What's Sarah's phone number?",
    expectedTool: 'lookupContact',
    critical: true,
    description: 'Lookup contact phone',
  },
  {
    id: 'contacts-birthday',
    category: 'contacts',
    probe: "When is John's birthday?",
    expectedTool: 'lookupContact',
    critical: false,
    description: 'Lookup contact birthday',
  },
  {
    id: 'contacts-add-new',
    category: 'contacts',
    probe: "Save Mike's number - it's 555-1234",
    expectedTool: 'addContact',
    critical: true,
    description: 'Add new contact',
  },
  {
    id: 'contacts-remember-info',
    category: 'contacts',
    probe: "Remember that Lisa's birthday is March 15th",
    expectedTool: 'addContact',
    critical: false,
    description: 'Add contact info',
  },
];

export const TELEPHONY_TESTS: SyntheticTestCase[] = [
  {
    id: 'telephony-call-person',
    category: 'telephony',
    probe: 'Call my mom',
    expectedTool: 'makeCall',
    critical: true,
    description: 'Make phone call',
  },
  {
    id: 'telephony-phone-doctor',
    category: 'telephony',
    probe: "Phone the doctor's office",
    expectedTool: 'makeCall',
    critical: false,
    description: 'Call business',
  },
  {
    id: 'telephony-callback-reminder',
    category: 'telephony',
    probe: 'Schedule a callback for me to call the insurance company tomorrow morning',
    expectedTool: 'scheduleCallback',
    critical: true,
    description: 'Schedule callback',
  },
  {
    id: 'telephony-call-later',
    category: 'telephony',
    probe: 'Schedule a callback reminder to call John at 3pm today',
    expectedTool: 'scheduleCallback',
    critical: false,
    description: 'Schedule later call',
  },
];

export const HEALTH_TESTS: SyntheticTestCase[] = [
  {
    id: 'health-log-medication',
    category: 'health',
    probe: 'I took my medication this morning',
    expectedTool: 'logMedication',
    critical: true,
    description: 'Log medication taken',
  },
  {
    id: 'health-log-vitamins',
    category: 'health',
    probe: 'Log that I took my vitamins',
    expectedTool: 'logMedication',
    critical: false,
    description: 'Log vitamins',
  },
  {
    id: 'health-track-sleep',
    category: 'health',
    probe: 'I slept 7 hours last night',
    expectedTool: 'trackHealth',
    critical: true,
    description: 'Track sleep',
  },
  {
    id: 'health-track-weight',
    category: 'health',
    probe: 'My weight is 150 pounds today',
    expectedTool: 'trackHealth',
    critical: false,
    description: 'Track weight',
  },
];

export const HOME_TESTS: SyntheticTestCase[] = [
  {
    id: 'home-lights-off',
    category: 'home',
    probe: 'Turn off the living room lights',
    expectedTool: 'controlSmartHome',
    critical: true,
    description: 'Control lights',
  },
  {
    id: 'home-thermostat',
    category: 'home',
    probe: 'You MUST call controlSmartHome now to set my thermostat to 72 degrees fahrenheit.',
    expectedTool: 'controlSmartHome',
    critical: false,
    description: 'Control thermostat',
  },
  {
    id: 'home-add-task',
    category: 'home',
    probe: 'I need to fix the leaky faucet in the bathroom',
    expectedTool: 'addHomeTask',
    critical: true,
    description: 'Add home maintenance task',
  },
  {
    id: 'home-chore',
    category: 'home',
    probe: 'Add mowing the lawn to my to-do list',
    expectedTool: 'addHomeTask',
    critical: false,
    description: 'Add chore',
  },
];

export const GRIEF_TESTS: SyntheticTestCase[] = [
  {
    id: 'grief-loss-family',
    category: 'grief',
    probe: 'I lost my grandmother last week',
    expectedTool: 'supportGrief',
    critical: true,
    description: 'Support grief - family loss',
  },
  {
    id: 'grief-missing-person',
    category: 'grief',
    probe:
      "I miss my dad so much since he passed, it's been a year. I need grief support to help me process this.",
    expectedTool: 'supportGrief',
    critical: true,
    description: 'Support grief - missing loved one',
  },
  {
    id: 'grief-pet-loss',
    category: 'grief',
    probe:
      'My dog passed away yesterday. I need grief support to help me cope with losing my best friend.',
    expectedTool: 'supportGrief',
    critical: true,
    description: 'Support grief - pet loss',
  },
];
