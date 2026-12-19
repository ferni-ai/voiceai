/**
 * Wisdom, contacts, telephony, health, home, care, career, and decision tool declarations.
 *
 * @module cli/commands/synthetic-e2e/tools-life
 */

import type { SimpleFunctionDeclaration } from './types.js';

export const LIFE_TOOLS: SimpleFunctionDeclaration[] = [
  // Wisdom tools (Nayan domain)
  {
    name: 'getWisdom',
    description: `Share wisdom, quotes, or philosophical guidance.
Use when user asks:
- "I need some wisdom"
- "Share a quote about..."
- "What would a stoic say about..."`,
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic for wisdom' },
        tradition: { type: 'string', description: 'Tradition: stoic, buddhist, general, etc.' },
      },
    },
  },
  {
    name: 'exploreValues',
    description: `Help user explore and clarify their values.
Use when user asks:
- "What do I truly value?"
- "Help me understand my priorities"
- "I feel lost about what matters"`,
    parameters: {
      type: 'object',
      properties: {
        context: { type: 'string', description: 'Current situation or question' },
      },
    },
  },
  // Contacts tools
  {
    name: 'lookupContact',
    description: `Look up information about a person/contact.
Use when user asks:
- "What's Sarah's phone number?"
- "When is John's birthday?"
- "Tell me about my friend Mike"`,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Person to look up' },
        infoType: { type: 'string', description: 'What info: phone, email, birthday, etc.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'addContact',
    description: `Add or update a contact.
Use when user wants to:
- "Save John's number"
- "Remember that Sarah's birthday is March 5"
- "Add this person to my contacts"`,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Contact name' },
        info: { type: 'string', description: 'Information to save' },
      },
      required: ['name', 'info'],
    },
  },
  // Telephony tools
  {
    name: 'makeCall',
    description: `Initiate a phone call.
Use when user wants to:
- "Call my mom"
- "Phone the doctor's office"
- "Make a call to..."`,
    parameters: {
      type: 'object',
      properties: {
        recipient: { type: 'string', description: 'Who to call' },
        reason: { type: 'string', description: 'Purpose of call' },
      },
      required: ['recipient'],
    },
  },
  {
    name: 'scheduleCallback',
    description: `Schedule a callback or reminder to call.
Use when user wants:
- "Remind me to call back"
- "Schedule a call for later"
- "I need to call them tomorrow"`,
    parameters: {
      type: 'object',
      properties: {
        recipient: { type: 'string', description: 'Who to call' },
        when: { type: 'string', description: 'When to call back' },
      },
      required: ['recipient', 'when'],
    },
  },
  // Health tools
  {
    name: 'logMedication',
    description: `Log that medication was taken.
Use when user says:
- "I took my medication"
- "Log my vitamins"
- "I had my morning pills"`,
    parameters: {
      type: 'object',
      properties: {
        medication: { type: 'string', description: 'Which medication' },
        dosage: { type: 'string', description: 'Dosage taken' },
      },
      required: ['medication'],
    },
  },
  {
    name: 'trackHealth',
    description: `Track health metrics (weight, sleep, mood, etc.).
Use when user reports:
- "I slept 7 hours"
- "My weight is 150"
- "I'm feeling great today"`,
    parameters: {
      type: 'object',
      properties: {
        metric: { type: 'string', description: 'What to track' },
        value: { type: 'string', description: 'The value' },
      },
      required: ['metric', 'value'],
    },
  },
  // Home tools
  {
    name: 'controlSmartHome',
    description: `Control smart home devices.
Use when user wants to:
- "Turn off the lights"
- "Set thermostat to 72"
- "Lock the front door"`,
    parameters: {
      type: 'object',
      properties: {
        device: { type: 'string', description: 'Device to control' },
        action: { type: 'string', description: 'What action to take' },
        value: { type: 'string', description: 'Value if applicable' },
      },
      required: ['device', 'action'],
    },
  },
  {
    name: 'addHomeTask',
    description: `Add a home maintenance task or chore.
Use when user mentions:
- "I need to fix the leaky faucet"
- "Add mowing lawn to my list"
- "Remind me about home maintenance"`,
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'The home task' },
        priority: { type: 'string', description: 'Priority level' },
        dueDate: { type: 'string', description: 'When to complete' },
      },
      required: ['task'],
    },
  },
  // Grief tools
  {
    name: 'supportGrief',
    description: `Provide gentle grief support.
Use when user mentions loss or grief:
- "I lost my grandmother"
- "I'm grieving..."
- "I miss [person] so much"

🚨 Handle with extreme care and empathy.`,
    parameters: {
      type: 'object',
      properties: {
        lossType: { type: 'string', description: 'Type of loss' },
        stage: { type: 'string', description: 'Where they are in grief journey' },
      },
    },
  },
  // Career tools
  {
    name: 'prepareInterview',
    description: `Help prepare for job interviews.
Use when user mentions:
- "I have an interview coming up"
- "Help me prepare for my interview"
- "Practice interview questions"`,
    parameters: {
      type: 'object',
      properties: {
        company: { type: 'string', description: 'Company interviewing with' },
        role: { type: 'string', description: 'Role applying for' },
        interviewType: { type: 'string', description: 'Type: behavioral, technical, etc.' },
      },
    },
  },
  {
    name: 'updateResume',
    description: `Help with resume updates or job search.
Use when user wants to:
- "Update my resume"
- "Help me with my LinkedIn"
- "I'm looking for a new job"`,
    parameters: {
      type: 'object',
      properties: {
        focus: { type: 'string', description: 'What to update or focus on' },
      },
    },
  },
  // Decision tools
  {
    name: 'analyzeDecision',
    description: `Help analyze and make decisions.
Use when user says:
- "I can't decide between..."
- "Help me think through this decision"
- "Should I X or Y?"`,
    parameters: {
      type: 'object',
      properties: {
        decision: { type: 'string', description: 'The decision to analyze' },
        options: { type: 'string', description: 'Available options' },
        criteria: { type: 'string', description: 'What matters most' },
      },
      required: ['decision'],
    },
  },
];
