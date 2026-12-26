import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: the early turn opener answers a win ("I got the job") with a cheer or victory hum and a story turning ("you won't believe who showed up") with "Ooooh." or a playful "dun, dun, dunnn", and their birthday today with a sung "happy birthday to youuu!", from MOMENT_TAKES in the persona's voice, instead of its plain clip. Two a call at most, never on grief, hard news, a laugh or a grave call. On renders the candidate takes (not yet rated by Seth); shadow logs MOMENT_SOUNDS per opener it would change and renders nothing. Needs TURN_OPENING_SOUND=early and VOICED_PRESENCE=on. Read in agents/integrations/moment-sounds.ts and agents/shared/voiced-take-render.ts.
export const MOMENT_SOUNDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6317',
} as const satisfies FlagSpec;
