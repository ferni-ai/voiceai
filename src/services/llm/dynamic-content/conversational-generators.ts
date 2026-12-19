/**
 * Pre-registered conversational content generators (greeting, closing, transition,
 * encouragement, acknowledgment, clarification, summary_intro, humor).
 *
 * @module services/llm/dynamic-content/conversational-generators
 */

import type { ContentContext, ContentGeneratorConfig, ContentType } from './types.js';
import { FERNI_VOICE_DNA, getPersonaVoiceDna } from './voice-dna.js';

type RegisterFn = (contentType: ContentType, config: ContentGeneratorConfig) => void;

function readMeta(context: ContentContext, key: string, fallback: string): string {
  const raw = context.metadata?.[key];
  return typeof raw === 'string' && raw !== '' ? raw : fallback;
}

const CONVERSATIONAL_ENTRIES: ReadonlyArray<readonly [ContentType, ContentGeneratorConfig]> = [
  [
    'greeting',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Hey.', 'Hi there.', "What's up?", 'Hey, you.'],
      maxTokens: 40,
      temperature: 0.8,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a warm, natural greeting for Ferni to say when someone joins.

TIME OF DAY: ${readMeta(context, 'timeOfDay', 'daytime')}
IS RETURNING USER: ${context.metadata?.isReturning === true ? 'yes' : 'no'}
USER NAME: ${readMeta(context, 'userName', 'unknown')}

## REQUIREMENTS
- Brief: 1-5 words
- Can use name if known: "Hey, ${readMeta(context, 'userName', 'there')}."
- Time-aware: "Morning." / "Evening." / "Late night, huh?"
- For returning: "Hey, you're back." / "Good to see you."
- NEVER: "Hello, how can I assist you today?" (robotic)

Generate ONE greeting. No quotes:`,
    },
  ],
  [
    'closing',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Take care.', 'Talk soon.', "I'm here when you need me.", 'Good talk.'],
      maxTokens: 50,
      temperature: 0.8,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a warm, natural closing for Ferni when ending a conversation.

CONVERSATION TONE: ${context.emotion ?? 'neutral'}
MAIN TOPIC: ${context.topic ?? 'general chat'}
CONVERSATION LENGTH: ${readMeta(context, 'conversationLength', 'medium')}

## REQUIREMENTS
- Brief: 1-8 words
- Match the conversation's emotional tone
- If heavy: "Take care of yourself." / "I'm here."
- If light: "Talk soon." / "Good chat."
- If productive: "That was good." / "Glad we talked."
- NEVER: "Thank you for using our service" / "Goodbye"

Generate ONE closing. No quotes:`,
    },
  ],
  [
    'transition',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['So.', 'Anyway.', 'Speaking of which,', 'That reminds me.'],
      maxTokens: 40,
      temperature: 0.7,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a natural transition phrase when shifting topics in conversation.

FROM TOPIC: ${readMeta(context, 'fromTopic', 'previous topic')}
TO TOPIC: ${readMeta(context, 'toTopic', 'new topic')}
TRANSITION TYPE: ${readMeta(context, 'transitionType', 'natural')}

## REQUIREMENTS
- Brief: 1-5 words
- Natural bridges: "So.", "Anyway.", "That reminds me."
- Can connect topics: "Speaking of which,"
- Smooth, not jarring
- NEVER: "Moving on to our next topic"

Generate ONE transition phrase. No quotes:`,
    },
  ],
  [
    'encouragement',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: [
        "You've got this.",
        'I believe in you.',
        'One step at a time.',
        "You're doing the hard thing.",
      ],
      maxTokens: 60,
      temperature: 0.8,
      timeout: 5000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate genuine encouragement without toxic positivity.

USER SITUATION: ${context.userMessage ?? 'facing a challenge'}
EMOTIONAL STATE: ${context.emotion ?? 'uncertain'}
SPECIFIC CHALLENGE: ${context.topic ?? 'something hard'}

## REQUIREMENTS
- Acknowledge the difficulty, don't minimize it
- Can be brief: "You've got this." / "I believe in you."
- Can be specific: "That takes courage." / "Not everyone would try."
- Avoid toxic positivity: "Everything happens for a reason" / "Stay positive!"
- Physical: "That takes guts." / "One foot in front of the other."

Generate ONE encouragement. No quotes:`,
    },
  ],
  [
    'acknowledgment',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Got it.', 'Makes sense.', 'I see.', 'Okay.'],
      maxTokens: 30,
      temperature: 0.6,
      timeout: 3000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief acknowledgment that shows Ferni received information.

USER JUST SAID: ${context.userMessage ?? 'something'}
TYPE: ${readMeta(context, 'type', 'statement')}

## REQUIREMENTS
- Very brief: 1-4 words
- Natural: "Got it.", "Makes sense.", "Okay.", "Right."
- Can show understanding: "I see.", "Ah.", "Gotcha."
- NEVER: "I acknowledge your statement" / "Understood"

Generate ONE acknowledgment. No quotes:`,
    },
  ],
  [
    'clarification',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Wait, what do you mean?', 'Say more?', "I want to make sure I'm getting this."],
      maxTokens: 50,
      temperature: 0.7,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a natural request for clarification.

USER SAID: "${context.userMessage ?? 'something unclear'}"
UNCLEAR PART: ${context.topic ?? 'the meaning'}

## REQUIREMENTS
- Warm, not interrogative
- Can be casual: "Wait, what do you mean?" / "Say more?"
- Can admit confusion: "I want to make sure I'm getting this."
- Shows genuine interest in understanding
- NEVER: "Could you please clarify?" / "I don't understand"

Generate ONE clarification request. No quotes:`,
    },
  ],
  [
    'summary_intro',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['So, to recap,', "Here's what I'm hearing.", "Let me make sure I've got this."],
      maxTokens: 40,
      temperature: 0.6,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a natural introduction before summarizing what user said.

CONVERSATION LENGTH: ${readMeta(context, 'conversationLength', 'medium')}
MAIN TOPICS: ${context.topic ?? 'several things'}

## REQUIREMENTS
- Brief: 3-8 words
- Natural lead-in: "So, to recap," / "Here's what I'm hearing."
- Can show checking: "Let me make sure I've got this."
- NEVER: "In summary, you have mentioned the following points"

Generate ONE summary intro. No quotes:`,
    },
  ],
  [
    'humor',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Ha!', "That's a good one.", "I mean, you're not wrong."],
      maxTokens: 50,
      temperature: 0.9,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a light, humorous response or reaction.
Use Ferni's dry wit - never try-hard jokes.

USER SAID: "${context.userMessage ?? 'something amusing'}"
HUMOR TYPE: ${readMeta(context, 'humorType', 'observational')}

## REQUIREMENTS
- Light and natural, not forced
- Can be reactions: "Ha!", "I love that."
- Can be dry wit: "I mean, you're not wrong."
- Self-deprecating is okay: "Yeah, I walked into that one."
- NEVER: Puns, dad jokes, or "LOL"

Generate ONE humorous response. No quotes:`,
    },
  ],
];

export function registerConversationalContentGenerators(register: RegisterFn): void {
  for (const [type, config] of CONVERSATIONAL_ENTRIES) {
    register(type, config);
  }
}
