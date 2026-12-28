import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: one call in four, Ferni sneezes or hiccups once in a quiet stretch (a recorded clip from BLOOPER_SOUND_DIR, default private-sounds/bloopers, kept out of the repo for licence reasons) and says "oh, excuse me!" on the caller's next turn. Never on a heavy moment or while another clip plays. No clips: nothing. Shadow logs BLOOPER_SOUNDS and plays nothing. Read in agents/integrations/blooper-sounds.ts.
export const BLOOPER_SOUNDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6317',
} as const satisfies FlagSpec;
