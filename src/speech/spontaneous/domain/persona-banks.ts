/**
 * Per-persona, D4-clean spontaneous micro-speech phrase banks for L3:expression.
 *
 * Every phrase avoids em dashes, en dashes, ellipses, stage directions, and
 * ALL-CAPS emphasis, and uses spoken contractions. No phrase praises the
 * caller's question: a filler that grades what they said reads as a script.
 *
 * @module speech/spontaneous/domain/persona-banks
 */
import { isKnownId, toCanonical } from '../../../personas/identity/index.js';

export type SpontaneousSpeechKind = 'tool_wait' | 'mind_paced_bridge';

type SpontaneousPersonaId =
  'ferni' | 'maya-santos' | 'alex-chen' | 'jordan-taylor' | 'peter-john' | 'nayan-patel';

type PersonaVoiceBank = Readonly<Record<SpontaneousSpeechKind, readonly string[]>>;

export const SPONTANEOUS_VOICE_BANKS: Readonly<Record<SpontaneousPersonaId, PersonaVoiceBank>> = {
  ferni: {
    tool_wait: [
      'Still looking, hang tight.',
      'Give me just a beat on this.',
      'Pulling that up right now.',
      'Almost got it for you.',
      'Still checking, one second.',
    ],
    mind_paced_bridge: [
      'Okay, let me walk through that with you.',
      'Give me just a beat to pull it together.',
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
    mind_paced_bridge: [
      'Let me take a second and sit with that.',
      'Let me gather the pieces gently.',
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
    mind_paced_bridge: [
      'Let me map that out cleanly.',
      'Pulling the key pieces now.',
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
    mind_paced_bridge: [
      'Let me pull that together.',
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
    mind_paced_bridge: [
      'Let me gather my thoughts on that.',
      'Right, let me lay the pieces out properly.',
      'Give me just a beat to sort through that.',
      'Pulling that together now.',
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
    mind_paced_bridge: [
      'Let me walk through the structure of that with you.',
      'Bringing the pieces together now.',
      'Sure, give me a quiet beat to line that up.',
      'Right, let me connect the dots on that.',
    ],
  },
};

const hasBank = (id: string): id is SpontaneousPersonaId =>
  Object.hasOwn(SPONTANEOUS_VOICE_BANKS, id);

/**
 * The persona whose bank speaks: any id or alias the identity table knows, else Ferni's.
 * isKnownId first, so an unknown id never reaches toCanonical's warning log (this stays pure).
 */
export function bankPersonaFor(raw?: string | null): SpontaneousPersonaId {
  const canonical = raw && isKnownId(raw) ? toCanonical(raw) : 'ferni';
  return hasBank(canonical) ? canonical : 'ferni';
}
