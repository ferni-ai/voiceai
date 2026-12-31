import type { FlagSpec } from '../flag-spec.js';

// off | on (#4806): a crisis or human-transfer tool that throws, or returns nothing, gives the shared crisis fallback words with the 988 line (getCrisisFallbackResponse), typed as a failure when CRISIS_TOOL_TYPED_FAILURE is on. A result with words is never changed. Off: a throw reaches the SDK as before. Read from process.env (tools/registry/safety-tool-throw.ts, a layer of registeredCreate).
export const CRISIS_TOOL_THROW_KEEPS_988 = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4806',
} as const satisfies FlagSpec;
