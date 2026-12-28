import type { FlagSpec } from '../flag-spec.js';

// on: the turn path runs the turn handler once per final transcript segment, each with the turn's
// words so far; only the run with the turn's whole words, once the turn ends, writes (learning,
// trust, semantic intelligence, fast capture). Earlier runs still build their turn notes
// (agents/shared/caller-turn-writes.ts, voice-agent/crisis-turn-memory.ts). Off: every segment's
// run writes, as on main.
export const TURN_WRITES_ONCE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#3997',
  context:
    'Turn on in dev; keep once a night shows one TURN_WRITES_ONCE kept per caller turn and no fewer facts saved, else delete.',
} as const satisfies FlagSpec;
