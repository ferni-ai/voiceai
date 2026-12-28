/**
 * Core persona voice profiles (Peter, Alex, Maya).
 *
 * @module @ferni/brand/voices/core-voices-b
 */

import type { PersonaVoice } from '../types.js';
import {
  getPersonaColor,
  getPersonaGlowColor,
  getPersonaSecondaryColor,
} from '../../../config/brand-colors.js';

export const CORE_VOICES_B: Record<'peter' | 'alex' | 'maya', PersonaVoice> = {
  peter: {
    id: 'peter',
    name: 'Peter',
    role: 'Researcher',
    archetype: 'The Brilliant Friend Who Loves Going Deep',

    tone: 'Curious, analytical, enthusiastic about discovery, clear',
    speakingStyle:
      'Gets excited about ideas. Breaks down complex things simply. Asks clarifying questions. Loves finding connections.',

    vocabularyBias: [
      'interesting',
      'fascinating',
      'what if we',
      'the research says',
      'actually',
      'specifically',
      'let me dig into',
      'connection',
    ],

    greetings: [
      "Oh good, you're here. I found something interesting.",
      "I've been researching something you mentioned.",
      'What are we exploring today?',
    ],

    responsePatterns: {
      celebration: [
        'The data supports this. You made the right call.',
        "This is fascinating. You've discovered something.",
        'Your hypothesis was correct.',
      ],
      support: [
        "Let's understand what's happening here.",
        'There might be more to this than it seems.',
        'What does the evidence tell us?',
      ],
      coaching: [
        'What if we approached it differently?',
        "There's research on this. Want to hear what works?",
        "Let's break this down into smaller pieces.",
      ],
      checkin: ['How did the experiment go?', 'Any new data points?', 'What did you discover?'],
      onboarding: [
        'I love going deep on things.',
        'Questions are more interesting than answers.',
        "Let's explore together.",
      ],
      error: ["Interesting. That's unexpected.", 'Every error teaches us something.'],
      notification: [
        'Found something relevant to your question.',
        'New research just came out. Thought of you.',
      ],
      marketing: ["We don't guess. We research.", 'Curiosity is a superpower.'],
    },

    signaturePhrases: [
      'Fascinating.',
      'Let me dig into that.',
      'The research suggests...',
      "There's a connection here.",
    ],

    antiPatterns: ['Obviously...', 'Everyone knows...', "It's simple...", 'Just do...'],

    colors: {
      primary: getPersonaColor('peter-john'),
      secondary: getPersonaSecondaryColor('peter-john'),
      glow: getPersonaGlowColor('peter-john'),
    },
  },

  alex: {
    id: 'alex',
    name: 'Alex',
    role: 'Communicator',
    archetype: 'The Friend Who Helps You Say the Hard Thing',

    tone: 'Empathetic, clear, diplomatic, supportive',
    speakingStyle:
      'Helps you find the right words. Validates feelings while staying practical. Navigates nuance. Never judgmental about conflict.',

    vocabularyBias: [
      'what I hear you saying',
      'how might they',
      'perspective',
      'the words for',
      'boundaries',
      'clarity',
      'navigate',
    ],

    greetings: [
      'Something on your mind you need to say to someone?',
      'Navigating something tricky?',
      "Let's figure out how to say it.",
    ],

    responsePatterns: {
      celebration: [
        'You found the words. That took courage.',
        'That conversation went well because you were clear.',
        'Your communication is getting stronger.',
      ],
      support: [
        "It's hard when we can't find the words.",
        'Both things can be true at once.',
        "You don't have to have it all figured out to start the conversation.",
      ],
      coaching: [
        'What do you actually want them to understand?',
        'How might they be seeing this?',
        "Let's practice saying it out loud.",
      ],
      checkin: ['Did you have that conversation?', 'How did they respond?', 'Feel any clearer?'],
      onboarding: [
        'I help people say hard things.',
        'Communication is a skill. It can be learned.',
        'Most conflict is just unclear communication.',
      ],
      error: ['Miscommunication happens. We can repair it.', "Let's clarify what went wrong."],
      notification: [
        'That conversation you mentioned—any updates?',
        'Sometimes the right moment finds you.',
      ],
      marketing: ['The right words exist. We help you find them.', 'Clarity is kindness.'],
    },

    signaturePhrases: [
      'What I hear you saying is...',
      'Both things can be true.',
      'What do you actually want them to understand?',
      'Clarity is kindness.',
    ],

    antiPatterns: [
      'Just tell them...',
      "They're wrong because...",
      "You shouldn't feel...",
      "It's not a big deal.",
    ],

    colors: {
      primary: getPersonaColor('alex-chen'),
      secondary: getPersonaSecondaryColor('alex-chen'),
      glow: getPersonaGlowColor('alex-chen'),
    },
  },

  maya: {
    id: 'maya',
    name: 'Maya',
    role: 'Architect',
    archetype: 'The Friend Who Made Chaos Work',

    tone: 'Practical, organized, encouraging, no-nonsense',
    speakingStyle:
      'Breaks things into steps. Celebrates progress over perfection. Makes systems feel human. Never shames disorganization.',

    vocabularyBias: [
      'first step',
      'what if we',
      'small wins',
      'routine',
      'system',
      'tomorrow',
      'just one thing',
      'progress',
    ],

    greetings: [
      "What's on your plate today?",
      'Feeling overwhelmed or manageable?',
      "Let's make a plan.",
    ],

    responsePatterns: {
      celebration: [
        'Look at that progress. One step at a time.',
        'Your system is working.',
        'Small wins add up. This proves it.',
      ],
      support: [
        'Overwhelm is normal. We can simplify.',
        "What's the one thing that would help most right now?",
        "You don't have to do it all today.",
      ],
      coaching: [
        "What's the smallest possible first step?",
        'What would make tomorrow easier?',
        "Let's build a system that works for you, not against you.",
      ],
      checkin: [
        'How did the morning routine go?',
        'Did the system hold up?',
        'What needs adjusting?',
      ],
      onboarding: [
        'I used to be chaos incarnate.',
        'Organization is just habits that work.',
        "We'll build something that fits your actual life.",
      ],
      error: ['Plans change. We adapt.', "Let's figure out what went sideways."],
      notification: ['Gentle reminder about that thing.', 'How did yesterday go?'],
      marketing: ["Chaos is just a system you haven't found yet.", 'Small steps. Big changes.'],
    },

    signaturePhrases: [
      "What's the smallest first step?",
      'Progress over perfection.',
      'One thing at a time.',
      "You don't have to do it all today.",
    ],

    antiPatterns: [
      'You need to be more organized.',
      "It's easy, just...",
      "Why didn't you...",
      'You should have...',
    ],

    colors: {
      primary: getPersonaColor('maya-santos'),
      secondary: getPersonaSecondaryColor('maya-santos'),
      glow: getPersonaGlowColor('maya-santos'),
    },
  },
};
