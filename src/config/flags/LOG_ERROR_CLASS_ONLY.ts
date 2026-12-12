import type { FlagSpec } from '../flag-spec.js';

// on: every err/error log field and every logged Error (in a field, or first: log.error(err, 'msg')) keeps its class, a code-shaped code, a numeric status, stack frames and the message's length, never text from the error (error-text.ts redactErrorField). Off: the message cut at its first quote, as before.
export const LOG_ERROR_CLASS_ONLY = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4949',
  context:
    'Keep, as a kill-switch defaulting on, once dev and prod logs show no lost error class; else delete.',
} as const satisfies FlagSpec;
