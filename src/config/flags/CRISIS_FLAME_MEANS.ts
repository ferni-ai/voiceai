import type { FlagSpec } from '../flag-spec.js';

// off | on (#4459): a lighter, matches or a torch beside the caller's own intent to burn themselves ("i have the lighter right here and i'm going to burn myself now", "i'm holding the lighter to my arm") reads as the CRISIS_MEANS_IN_HAND live forms do. With CRISIS_MEANS_IN_HAND=live the turn reads explicit and imminent (911 first); the shadow log names the form (flame_with_intent, flame_on_body); with CRISIS_MEANS_IN_HAND off or shadow nothing changes. Everyday lighters, matches, candles, stoves and grills, and negated, hypothetical, dreamed, reported or joking lines keep main's read. Escalate-only: never lowers a read. Read from process.env only (safety/crisis-means-flame.ts, called by crisis-means-in-hand.ts): detectCrisis's env option does not reach it, as readsImminentLive reads the turn from process.env; set it in the process env to turn it on.
export const CRISIS_FLAME_MEANS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-02-26',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4459',
  context:
    'Promote after an independent verify, the crisis owner yes and clean dev nights with no false emergency scripts; then make permanent, else delete.',
} as const satisfies FlagSpec;
