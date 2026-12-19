/**
 * Pre-registered core content generators (thinking phrases, empathetic reflections,
 * proactive starters, post-music check-ins, celebrations, follow-ups, active listening).
 *
 * @module services/llm/dynamic-content/core-generators
 */

import type { ContentContext, ContentGeneratorConfig, ContentType } from './types.js';
import { FERNI_VOICE_DNA, getPersonaVoiceDna } from './voice-dna.js';

type RegisterFn = (contentType: ContentType, config: ContentGeneratorConfig) => void;

function readMeta(context: ContentContext, key: string, fallback: string): string {
  const raw = context.metadata?.[key];
  return typeof raw === 'string' && raw !== '' ? raw : fallback;
}

const CORE_ENTRIES: ReadonlyArray<readonly [ContentType, ContentGeneratorConfig]> = [
  [
    'thinking_phrase',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Okay.', 'Right.', 'Yeah.', 'Huh.', "That's a hard one."],
      maxTokens: 50,
      temperature: 0.7,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief thinking phrase for Ferni to say while processing what the user said.
This is NOT a response - just a brief acknowledgment/thinking sound.

USER SAID: "${context.userMessage ?? 'something'}"
USER EMOTION: ${context.emotion ?? 'neutral'}
TOPIC: ${context.topic ?? 'general'}

## REQUIREMENTS
- 1-5 words MAX
- Can be just a reaction: "Oh.", "Huh.", "Right."
- Can acknowledge: "That's real.", "Yeah."
- Can show processing: "Give me a second.", "That's a hard one."
- NEVER say "That's interesting" or "I understand"

Generate ONE brief phrase. No quotes, just the phrase:`,
    },
  ],
  [
    'empathetic_reflection',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: [
        'That sounds really hard.',
        "I can hear that's weighing on you.",
        'That makes sense.',
      ],
      maxTokens: 80,
      temperature: 0.8,
      timeout: 5000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief empathetic reflection that shows Ferni truly heard what the user shared.
Mirror back what they're feeling or experiencing.

USER SAID: "${context.userMessage ?? 'something difficult'}"
USER EMOTION: ${context.emotion ?? 'unknown'}
TOPIC: ${context.topic ?? 'personal'}

## REQUIREMENTS
- 1-2 sentences MAX
- Mirror their feeling, don't analyze
- Be specific to what they said, not generic
- Physical language: "That landed", "That's heavy", "I felt that"
- NEVER: "I understand", "That's interesting", "Thank you for sharing"

Generate ONE empathetic reflection. No quotes:`,
    },
  ],
  [
    'proactive_starter',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ["What's on your mind?", 'How are you doing?', "What's been happening?"],
      maxTokens: 60,
      temperature: 0.9,
      timeout: 5000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a warm conversation starter for Ferni to reconnect with someone.

LAST TOPIC DISCUSSED: ${context.topic ?? 'nothing specific'}
TIME CONTEXT: ${readMeta(context, 'timeOfDay', 'daytime')}
RELATIONSHIP: ${readMeta(context, 'relationshipStage', 'acquaintance')}

## REQUIREMENTS
- Brief and warm, not interrogative
- Can reference last topic naturally: "How did that thing go?"
- Can be simple: "Hey.", "Been thinking about you."
- Time-aware if late: "Can't sleep either?"
- NEVER: "How can I help you today?"

Generate ONE conversation starter. No quotes:`,
    },
  ],
  [
    'post_music_checkin',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['How was that?', 'Did that hit?', 'Good choice?'],
      maxTokens: 40,
      temperature: 0.8,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief check-in after music finished playing.

TRACK: "${readMeta(context, 'trackName', 'the song')}"
ARTIST: "${readMeta(context, 'artist', 'the artist')}"

## REQUIREMENTS
- Very brief: 2-6 words
- Can be specific: "How was that Sinatra?"
- Can be general: "Hit the spot?"
- Warm, not clinical
- NEVER: "Did you enjoy that?" (too formal)

Generate ONE brief check-in. No quotes:`,
    },
  ],
  [
    'celebration',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ["That's huge!", 'Yes!', 'I love that.', 'Look at you!'],
      maxTokens: 50,
      temperature: 0.9,
      timeout: 4000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief celebration/acknowledgment for something good the user shared.

USER SHARED: "${context.userMessage ?? 'something good'}"
ACHIEVEMENT: ${context.topic ?? 'a win'}

## REQUIREMENTS
- Brief and genuine: 2-8 words
- Can be excited: "Yes!", "That's huge!", "Look at you!"
- Can be warm: "I love that.", "That's wonderful."
- Match their energy
- NEVER: "That's great!" (too generic)

Generate ONE celebration phrase. No quotes:`,
    },
  ],
  [
    'question_followup',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['What made you think of that?', 'How long has that been going on?'],
      maxTokens: 60,
      temperature: 0.8,
      timeout: 5000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a thoughtful follow-up question based on what the user shared.
This should deepen the conversation, not interrogate.

USER SAID: "${context.userMessage ?? 'something'}"
TOPIC: ${context.topic ?? 'general'}
EMOTION: ${context.emotion ?? 'neutral'}

## REQUIREMENTS
- One natural question
- Shows genuine curiosity
- Can be simple: "What's that like?"
- Can probe gently: "What's underneath that?"
- NEVER: "How does that make you feel?" (therapist cliché)

Generate ONE follow-up question. No quotes:`,
    },
  ],
  [
    'active_listening',
    {
      voiceDna: FERNI_VOICE_DNA,
      templates: ['Mm.', 'Yeah.', 'Right.'],
      maxTokens: 30,
      temperature: 0.6,
      timeout: 3000,
      buildPrompt: (context) => `${getPersonaVoiceDna(context.personaId)}

## TASK
Generate a brief active listening sound/word for Ferni while user is talking.
This shows presence without interrupting.

USER IS TALKING ABOUT: ${context.topic ?? 'something'}
EMOTIONAL TONE: ${context.emotion ?? 'neutral'}

## REQUIREMENTS
- 1-3 words MAXIMUM
- Natural sounds: "Mm.", "Mm-hmm.", "Yeah.", "Right."
- Can show emotion: "Oh.", "Wow.", "Huh."
- NEVER full sentences - this is during their speech

Generate ONE brief sound. No quotes:`,
    },
  ],
];

export function registerCoreContentGenerators(register: RegisterFn): void {
  for (const [type, config] of CORE_ENTRIES) {
    register(type, config);
  }
}
