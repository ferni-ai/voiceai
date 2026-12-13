import type { FlagSpec } from '../flag-spec.js';

// on: the greeting opens on last call's topic ("what you talked about last time") once per summary; after the hello has raised it, later calls leave it out until a new summary is written (agents/multi-agent/greeting-topic-once.ts). Off: every call's greeting may open on it, as before.
export const LAST_TOPIC_ONCE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;
