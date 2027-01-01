import type { FlagSpec } from '../flag-spec.js';

// off | on: with FERNI_SELF_MEMORY on, the save-time filter keeps Ferni's own facts that it used to drop (a preference worded like a hypothetical, call words about his own people, a caller name his biography gives one of his people) and drops a fact that gives him a family role, a present job or a home his biography never names (reason not-in-biography). No model. Read in self-memory-own.ts ownFactsEnabled, by life-ledger.ts and ledger-retraction.ts. Only matters once FERNI_SELF_MEMORY is on.
export const SELF_MEMORY_OWN_FACTS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-04',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4763',
  context:
    'Promote with or after FERNI_SELF_MEMORY once the scorer shows the gain holds on new fictional sets; else delete.',
} as const satisfies FlagSpec;
