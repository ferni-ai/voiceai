import type { FlagSpec } from '../flag-spec.js';

// off | on: the reply after a crisis tool is never silence. When a crisis tool's result names 988,
// or came back empty or failed (it threw, or returned a failure), and the model's next generation
// says nothing (no words, no further tool call), or its stream fails, code says the crisis tool's
// own fallback words with the 988 line (getCrisisFallbackResponse) through the reply stream.
// Financial help (211) is not a crisis tool here. A reply with any words is untouched. Read in
// agents/personas/crisis-tool-line.ts, from the voice gate's gatedReply.
export const CRISIS_TOOL_NEVER_SILENT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#4806',
  context:
    'dev on first: a reply after a safety tool that came back empty says the tool fallback words once; prod on the owner yes',
} as const satisfies FlagSpec;
