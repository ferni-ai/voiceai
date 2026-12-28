import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that act only on the reply generation after a safety tool's result: the
 * model asked again once a crisis tool has run. No call in the reply grid (SHOWN_ON) runs a tool,
 * so the grid never reaches that generation, and the six readers never see a reply. This home is
 * open only to a flag whose named rows drive the real gate (gatedReply) with a request ending on
 * a tool call and its result, flag off then on, and assert that with it on the reply only gains
 * words (a crisis line where it said nothing), never loses or changes any the model said, and
 * that every other tool, and the flag off, read as on main.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const TOOL_REPLY_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // The reply after a crisis tool is never silence (crisis-tool-line.ts).
  CRISIS_TOOL_NEVER_SILENT: [
    {
      file: 'src/agents/personas/__tests__/crisis-tool-never-silent.test.ts',
      rows: [
        'on: a crisis tool, then an empty reply: the 988 words are said once, held path and gate off alike',
        'on: a crisis tool, then a reply with words: the reply is unchanged',
        'on: another tool, then an empty reply: nothing is added, as on main',
        'on: financial help (findFinancialAssistance, the financial-crisis branch), then an empty reply: nothing is added',
        'on: provideCrisisResources with an empty output, then an empty reply: the 988 words are said once',
        'on: quickCrisisResources threw, then an empty reply: the 988 words are said once',
        'on: the fail-closed hold drops the held reply and its replacement says nothing: the 988 words are said',
      ],
    },
  ],
};

export default TOOL_REPLY_SHOWN_ON;
