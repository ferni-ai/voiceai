import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: when the caller names someone or something he remembers from an earlier call (a proper name that is the subject of a stored fact), the early turn opener plays one of the kept recognition takes ("Ohh!", "Oh, mm!") in place of its "Mm". Once per name, two a call at most, never on hard or grave news or a crisis-held turn. Shadow logs MEMORY_RECOGNITION_SOUND for each opener it would change and plays the "Mm" as before. Needs TURN_OPENING_SOUND=early; VOICED_PRESENCE renders the takes (else the plain "Oh" clip). Read in agents/integrations/recognition-sound.ts.
export const MEMORY_RECOGNITION_SOUND = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6317',
} as const satisfies FlagSpec;
