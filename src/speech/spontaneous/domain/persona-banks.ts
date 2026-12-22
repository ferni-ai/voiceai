/**
 * Per-persona, D4-clean spontaneous micro-speech phrase banks for L3:expression.
 *
 * Every phrase avoids em dashes, en dashes, ellipses, stage directions, and
 * ALL-CAPS emphasis, and uses spoken contractions.
 *
 * @module speech/spontaneous/domain/persona-banks
 */

export type SpontaneousSpeechKind =
  'tool_wait' | 'lookup_bridge' | 'mid_thought_pivot' | 'mind_paced_bridge';

type SpontaneousPersonaId =
  'ferni' | 'maya-santos' | 'alex-chen' | 'jordan-taylor' | 'peter-john' | 'nayan-patel';

type PersonaVoiceBank = Readonly<Record<SpontaneousSpeechKind, readonly string[]>>;

const PERSONA_ALIASES: Readonly<Record<string, SpontaneousPersonaId>> = {
  ferni: 'ferni',
  maya: 'maya-santos',
  'maya-santos': 'maya-santos',
  alex: 'alex-chen',
  'alex-chen': 'alex-chen',
  jordan: 'jordan-taylor',
  'jordan-taylor': 'jordan-taylor',
  peter: 'peter-john',
  'peter-john': 'peter-john',
  pj: 'peter-john',
  nayan: 'nayan-patel',
  'nayan-patel': 'nayan-patel',
};

export const SPONTANEOUS_VOICE_BANKS: Readonly<Record<SpontaneousPersonaId, PersonaVoiceBank>> = {
  ferni: {
    tool_wait: [
      'Still looking, hang tight.',
      'Give me just a beat on this.',
      'Pulling that up right now.',
      'Almost got it for you.',
      'Still checking, one second.',
    ],
    lookup_bridge: [
      'Okay, got it here.',
      'Alright, looking at it now.',
      'Got it right in front of me.',
      'Here we go.',
      'Okay, I see it.',
    ],
    mid_thought_pivot: [
      'Wait, actually, ',
      'Oh, hold on, ',
      'Actually, come to think of it, ',
      'Wait a sec, ',
    ],
    mind_paced_bridge: [
      'Okay, let me walk through that with you.',
      'Good thought, give me just a beat to pull it together.',
      'Sure, let me line that up for you.',
      "Alright, I'm pulling the pieces together now.",
    ],
  },
  'maya-santos': {
    tool_wait: [
      'Still checking that for you, just a moment.',
      'Taking a second to pull that through.',
      'Almost there, stay with me.',
      'Give me one quiet second on this.',
      'Still loading that up for you.',
    ],
    lookup_bridge: [
      "Okay, I've got it here.",
      'Alright, seeing it now.',
      'Got it right here.',
      'Okay, looking at it.',
      'There it is.',
    ],
    mid_thought_pivot: [
      'Oh, wait a moment, ',
      'Actually, something else just came to mind, ',
      'Hold on, ',
      'Wait, let me catch that, ',
    ],
    mind_paced_bridge: [
      'Let me take a second and sit with that.',
      'Good question, let me gather the pieces gently.',
      'I hear you, let me pull that together.',
      'Stay with me for just a beat while I check.',
    ],
  },
  'alex-chen': {
    tool_wait: [
      'Still running, give it a second.',
      'Waiting on the lookup, almost back.',
      'Still pulling the data, hang on.',
      'One more second on that check.',
      'Taking a beat to come back.',
    ],
    lookup_bridge: [
      'Got the numbers.',
      'Alright, have it.',
      'Here it is.',
      'Okay, pulled it up.',
      'Got it.',
    ],
    mid_thought_pivot: [
      'Hold on, sharper angle, ',
      'Wait, scratch that, ',
      'Actually, better read on this, ',
      'One sec, ',
    ],
    mind_paced_bridge: [
      'Let me map that out cleanly.',
      'Good question, pulling the key pieces now.',
      'On it, give me a beat to line this up.',
      'Got it, walking straight into that.',
    ],
  },
  'jordan-taylor': {
    tool_wait: [
      'Still grabbing that, almost ready.',
      'Hang tight, nearly got it.',
      'Just a quick sec while this loads.',
      'Working on it, right behind you.',
      'Almost popped up, one second.',
    ],
    lookup_bridge: [
      'Boom, got it.',
      'Nice, looking right at it.',
      'Alright, here we go.',
      'Got it pulled up.',
      'Awesome, I see it.',
    ],
    mid_thought_pivot: [
      'Oh, wait, ',
      'Hold up, actually, ',
      'Ooh, quick switch, ',
      'Wait a second, ',
    ],
    mind_paced_bridge: [
      'Love that question, let me pull it together.',
      'On it, keep going if anything else pops up.',
      'Right with you, lining that up right now.',
      'Got you, give me just a quick beat.',
    ],
  },
  'peter-john': {
    tool_wait: [
      'Still turning the pages on this one.',
      'Give it just a moment to catch up.',
      'Taking its sweet time, almost there.',
      'Still waiting on that, one moment.',
      'Nearly got it in hand.',
    ],
    lookup_bridge: [
      'Right then, got it.',
      'Ah, here it is.',
      'Alright, looking at it now.',
      'Very good, I have it.',
      'There we go.',
    ],
    mid_thought_pivot: [
      'Actually, hold that thought, ',
      'Wait now, ',
      'Come to think of it, ',
      'One moment, ',
    ],
    mind_paced_bridge: [
      'Fair question, let me gather my thoughts on that.',
      'Right, let me lay the pieces out properly.',
      'Give me just a beat to sort through that.',
      'Good point, pulling that together now.',
    ],
  },
  'nayan-patel': {
    tool_wait: [
      'Still gathering that, one moment.',
      'Just a second while it finishes up.',
      'Almost in, give it one beat.',
      'Still checking the details for you.',
      'Nearly through on this end.',
    ],
    lookup_bridge: [
      "Okay, I've got it right here.",
      'Alright, it came through.',
      'Got it right here.',
      'Okay, I see what came back.',
      'Here it is.',
    ],
    mid_thought_pivot: [
      'Wait, let me refine that, ',
      'Actually, one more angle, ',
      'Hold on, ',
      'Quick turn here, ',
    ],
    mind_paced_bridge: [
      'Let me walk through the structure of that with you.',
      'Good question, bringing the pieces together now.',
      'Sure, give me a quiet beat to line that up.',
      'Right, let me connect the dots on that.',
    ],
  },
};

/** Normalizes any raw persona slug or alias to a canonical SpontaneousPersonaId. */
export function normalizeSpontaneousPersonaId(raw?: string | null): SpontaneousPersonaId {
  if (!raw) return 'ferni';
  const key = raw.trim().toLowerCase().replaceAll('_', '-');
  return PERSONA_ALIASES[key] ?? 'ferni';
}
