import type { FlagSpec } from '../flag-spec.js';

// Library only, not wired yet: turning this on changes nothing in a call. quirk-note.ts adds a callback hint only when the caller of quirkTurnNote passes `callback`, and no production caller does (turn-request.ts passes mood and careful only); wiring comes in its own PR. The library: an inside-joke ledger (laugh-verified capture, 72h cool-off, max 1/3 calls, 3-touch/2-miss auto-retire) and petty-detail winks, solo verified owner only. Off: byte-identical quirk-note baseline.
export const INSIDE_JOKE_CALLBACKS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
