import type { FlagSpec } from '../flag-spec.js';

// off | on (#4586): the CRISIS_CONFIRMED_CALL_RISK confirm counts one reader per caller line (readerKey hashes only the line, case and punctuation set aside), so two classifier runs of one line under another prompt, model, Ferni line or earlier lines never confirm a call on their own; the after-check then reads it. A pattern, a different line or an after-check that finds risk still confirms. Off: the key hashes the line, earlier lines, Ferni's line, prompt and model, as before. Read from the read's env (safety/crisis-one-reader.ts).
export const CRISIS_ONE_READER_PER_LINE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4586',
} as const satisfies FlagSpec;
