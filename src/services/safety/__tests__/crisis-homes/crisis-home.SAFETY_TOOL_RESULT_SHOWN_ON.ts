import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that change only what a safety tool returns, the result the model reads
 * after a crisis or human-transfer tool runs. The six readers and SHOWN_ON (the gate's reply)
 * never see a tool's result. This home is open only to a flag whose named rows run the real
 * tool, flag off then on, with its failure forced inside the tool, and assert that every word the
 * result carries on main, its 988 and crisis lines included, is still in the result and in what
 * the SDK hands the model; and that a tool that works returns exactly what it does on main.
 *
 * The census checks that each named file exists and holds each title as an it() or test() call,
 * as for MEMORY_ONLY. What a row asserts is a reviewer's check.
 */
export const SAFETY_TOOL_RESULT_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // A failed safety tool's fallback words come back as { success: false, error } (#4744).
  CRISIS_TOOL_TYPED_FAILURE: [
    {
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure.test.ts',
      rows: [
        'each tool, flag off: a throw returns the words alone, as on main',
        'each tool, flag on: a throw returns success false with the same words',
        'the fallbacks that carry 988 keep it, flag on and off; grounding has none, as on main',
        'each tool: the same result with the flag on and off',
        'each tool, flag on: through the SDK the failure reaches the model with its words, not as an error',
      ],
    },
    {
      // The semantic router and FTIS speak the failure's words, never "[object Object]" or "Done!".
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure-routed.test.ts',
      rows: [
        'flag on: each speaks its fallback words with the 988 line, success false',
        'flag off: each speaks its fallback words with success true, as on main',
        'flag on: each carries its fallback words with the 988 line, success false',
        'flag off: each carries its fallback words with success true, as on main',
      ],
    },
    {
      // The turn consumers of both routers speak those words instead of handing the turn on.
      file: 'src/tools/domains/crisis/__tests__/crisis-tool-typed-failure-consumers.test.ts',
      rows: [
        'flag on: the turn speaks its fallback words with the 988 line, success false, marked done',
        'flag off: the turn speaks its fallback words with success true, as on main',
        'flag on: the turn speaks its fallback words with the 988 line, success false',
        'flag on or off: its returned failure is spoken as on main, with no spokenFailure',
        'flag on or off: its thrown failure is not spoken and not marked done',
        'flag on or off: its returned failure goes back to the model, as on main',
      ],
    },
  ],
  // A crisis or human-transfer tool that throws or says nothing gives the crisis line (#4806).
  CRISIS_TOOL_THROW_KEEPS_988: [
    {
      file: 'src/tools/registry/__tests__/safety-tool-throw.test.ts',
      rows: [
        'off: a crisis tool that throws still throws, as on main',
        'on: a real crisis tool that throws gives the 988 line',
        'on: an empty result from a human-transfer tool gives the 988 line',
        'on: a crisis tool result with words is unchanged',
        'on: through the SDK the model reads the 988 line, not an internal error',
      ],
    },
  ],
};

export default SAFETY_TOOL_RESULT_SHOWN_ON;
