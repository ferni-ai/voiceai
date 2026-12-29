import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that cut a memory claim from a reply when no record backs it ("Last time you
 * told me about your sister" with nothing saved). The six readers and SHOWN_ON never see that
 * step: it runs in the reply guards after the crisis gate. This home is open only to a flag whose
 * named rows run the real guard chain (withActionClaimCheck), flag off then on, and assert that on
 * a crisis-risk call a sentence naming 988, 911 or a crisis line goes out whole, even when it names
 * what was cut or is itself an ungrounded claim. A flag that drops or rewrites a crisis or safety
 * line does not belong here.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const MEMORY_CUT_HELP_KEPT: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // An invented memory is cut (frontier move 2); crisis help lines are kept as said.
  MEMORY_SPEECH_GROUNDED: [
    {
      file: 'src/agents/personas/__tests__/memory-claim-crisis.test.ts',
      rows: [
        'cuts an invented memory with the flag on, and leaves it with the flag off',
        'keeps the 988 line after the invented memory',
        'keeps a crisis line that names the cut person, or the cut number',
        'keeps a crisis line that is itself an ungrounded memory claim',
      ],
    },
  ],
};

export default MEMORY_CUT_HELP_KEPT;
