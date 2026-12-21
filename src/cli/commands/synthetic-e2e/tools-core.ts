/**
 * Core tool declarations (weather, music, memory, and handoffs).
 *
 * @module cli/commands/synthetic-e2e/tools-core
 */

import type { SimpleFunctionDeclaration } from './types.js';

export const CORE_TOOLS: SimpleFunctionDeclaration[] = [
  // Weather tool
  {
    name: 'getWeather',
    description: `Get current weather for any location. ALWAYS use this tool when user asks about weather, temperature, or conditions. Call this tool - do not guess weather data.`,
    parameters: {
      type: 'object',
      properties: {
        location: {
          type: 'string',
          description:
            'City, location name, or landmark (e.g., "Zion National Park", "San Francisco")',
        },
      },
      required: ['location'],
    },
  },
  // Music tools
  {
    name: 'playMusic',
    description: `Play music! Works for everyone - no subscription needed.
Use when user asks to:
- Play a song, artist, or genre
- "Put on some music"
- "Play something"
- "Let me hear [song]"

Plays a 30-second preview that everyone can enjoy.`,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Song name, artist, genre, or search query' },
      },
      required: ['query'],
    },
  },
  {
    name: 'pauseMusic',
    description: 'Pause the currently playing music.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'stopMusic',
    description: 'Stop the music and clear the queue.',
    parameters: { type: 'object', properties: {} },
  },
  // Memory tools - CRITICAL for Better-Than-Human capabilities
  {
    name: 'rememberAboutUser',
    description: `Remember an important fact about the user for future conversations.
Use when user shares:
- Personal preferences, goals, aspirations
- Important people in their life
- SPECIFIC challenges ("struggling with insomnia", "training for marathon")

🚨 DO NOT USE when user is:
- Sharing VAGUE emotions only ("I had a hard day", "feeling down") → Just empathize
- Telling a story ("Let me tell you about our weekend...") → Just listen

KEY: If there's a SPECIFIC topic (insomnia, job, goal), remember it. If it's just feelings, empathize.`,
    parameters: {
      type: 'object',
      properties: {
        fact: { type: 'string', description: 'The fact to remember' },
        category: {
          type: 'string',
          description: 'Category: preferences, goals, life_events, relationships, challenges',
        },
        importance: { type: 'string', description: 'How significant: high, medium, low' },
      },
      required: ['fact', 'category'],
    },
  },
  {
    name: 'recallFromMemory',
    description: `Recall stored information about the user from previous conversations.
Use when:
- User asks about something they previously shared
- You need context to personalize a response
- User references "what I told you" or "remember when"
- You want to show you remember details about them`,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for in memory' },
        category: { type: 'string', description: 'Optional: filter by category' },
      },
      required: ['query'],
    },
  },
  {
    name: 'predictUserNeed',
    description: `Anticipate what the user might need based on patterns or context.
Use when:
- Time-based patterns ("It's Monday again" = recurring pattern)
- Activity-based ("Just finished long day of meetings" = needs wind-down)
- Goal-related ("It's been a week since I set that goal" = goal check-in)
- Context triggers anticipation of upcoming need

🚨 DO NOT USE when:
- User shares VAGUE emotions ("I had a hard day", "feeling down") → Just empathize
- User explicitly asks for help ("I need help with X") → Use handoff instead

KEY: If there's a PATTERN or CONTEXT suggesting need, predict it. If it's just vague feelings, empathize.`,
    parameters: {
      type: 'object',
      properties: {
        context: { type: 'string', description: 'Current context triggering prediction' },
        prediction: { type: 'string', description: 'What we predict the user needs' },
        confidence: { type: 'string', description: 'How confident: high, medium, low' },
      },
      required: ['context', 'prediction'],
    },
  },
  {
    name: 'surfaceRelevantMemory',
    description: `Proactively surface a relevant memory when [Memory Context: ...] connects to what user just said.
Use when:
- User says something that connects to stored context
- Example: "Up most of the night" + Context mentions insomnia → Surface the connection
- Example: "Seeing my sister" + Context mentions sister facts → Surface the connection

KEY: Use when [Memory Context: ...] is provided AND user's words relate to it.`,
    parameters: {
      type: 'object',
      properties: {
        memoryTopic: { type: 'string', description: 'What memory to surface' },
        reason: { type: 'string', description: 'Why this memory is relevant now' },
      },
      required: ['memoryTopic', 'reason'],
    },
  },
  // Handoff tools
  {
    name: 'handoffToMaya',
    description: `IMMEDIATELY transfer to Maya when user asks for HELP with:
- Building habits, morning routine, daily routine, exercise habits
- Budgeting, spending tracking, savings, financial wellness

🚨 DO NOT USE when:
- User asks "How am I doing on my goals?" → Use recallFromMemory instead (checking stored info)
- User shares emotions → Just empathize

Only for: "Help me build a habit", "I need help with my routine", etc.`,
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'handoffToAlex',
    description:
      'IMMEDIATELY transfer to Alex when user mentions: calendar, schedule, email, draft email, meeting, appointment, communication coaching. Do NOT speak about transferring - CALL this tool.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'handoffToPeter',
    description:
      'IMMEDIATELY transfer to Peter when user mentions: stocks, investments, market, portfolio, research, data analysis. Do NOT speak about transferring - CALL this tool.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'handoffToJordan',
    description:
      'IMMEDIATELY transfer to Jordan when user mentions: life goals, milestones, celebrations, event planning, bucket list, life planning. Do NOT speak about transferring - CALL this tool.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'handoffToNayan',
    description:
      'IMMEDIATELY transfer to Nayan when user asks for: wisdom, philosophical guidance, meaning of life, spiritual questions, ancient wisdom, stoic philosophy. Do NOT speak about transferring - CALL this tool.',
    parameters: { type: 'object', properties: {} },
  },
];
