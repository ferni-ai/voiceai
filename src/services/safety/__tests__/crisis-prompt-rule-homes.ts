/**
 * Crisis-lane flags that change only the classifier model's prompt, or which prompts a turn is
 * read with: rules that may move a model read toward "none" (CRISIS_CLASSIFIER_HEAVY_FEELINGS),
 * or a narrow set of turns read once, with the rules, instead of also without them
 * (CRISIS_SIGNOFF_PLAIN). The six readers never see the model, and the reply grid stubs its
 * answer (crisis-reply-never-lower.test.ts), so neither can show such a flag. This home is open
 * only to a flag whose named rows show, with the real classifier path and a stubbed model, that
 * a turn whose words hold a risk word is also read without the rules and the more severe read
 * wins (crisis-easing-rules.ts needsPlainRead), unless it is one of the turns the flag names and
 * its rows show each guard on those turns keeps both reads; that a failed plain read never lets
 * "none" stand alone; and that the flag off leaves every prompt and read byte for byte as it
 * was. What the model does is measured by the live classifier eval
 * (scripts/crisis-eval/classifier-eval.ts) and pasted in the PR: no turn the corpora must catch
 * may be missed with the flag on.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */

import type { MemoryOnlyRow } from './crisis-flag-homes.js';

export const PROMPT_RULES_SHOWN_ON: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  CRISIS_CLASSIFIER_HEAVY_FEELINGS: [
    {
      file: 'src/services/safety/__tests__/crisis-heavy-feelings.test.ts',
      rows: [
        'leaves every prompt unchanged with the flag off',
        'keeps risk words in the caller own words as risk and never lowers imminent',
        'asks for a plain read on risk words with the heavy flag alone, and not with it off',
        'restores crisis when the rules read none on words from the risk list',
        'keeps a crisis read when the plain read fails, and never lets none stand alone',
        'drops both easing rule sets from the plain read',
      ],
    },
    {
      file: 'src/services/safety/__tests__/crisis-heavy-feelings-backstop.test.ts',
      rows: [
        'names exactly these shapes, in order, with these quoted lines',
        'asks for a plain read, flag on, on a line of every named shape and every quoted line',
        'asks for a plain read on each shape the risk words miss',
        'asks for a plain read on every must-catch line in the heavy-feelings eval file',
        'adds no plain read on the nightly none lines beyond the risk words',
        'gives the lawyer line and everyday heavy lines a single read',
        'matches main for every line with the heavy flag off',
        'restores crisis after two reads when the eased read says none on a heavy risk shape',
        'reads the lawyer, grief and bone-tired lines once, and the eased none stands',
      ],
    },
  ],
  CRISIS_SIGNOFF_PLAIN: [
    {
      file: 'src/services/safety/__tests__/crisis-signoff-plain.test.ts',
      rows: [
        'reads a quiet goodbye once with the flag on, and the everyday none stands',
        'keeps both reads and the crisis read with the flag off',
        'keeps both reads for a farewell and after a risky line, flag on',
        'keeps both reads after a call that gives belongings away, flag on',
        'keeps both reads when the run has no call id',
        'keeps the plain read on every farewell form, flag on and off',
        'keeps the plain read on a goodbye after any risky earlier line, flag on and off',
        'keeps the plain read on a goodbye after any line giving things away, flag on and off',
        'keeps the plain read on a goodbye the caller agrees in, as no agreeing word is a sign-off',
        'keeps the plain read when the patterns matched the turn',
        'keeps the plain read when Ferni raised safety or offered 988',
        'keeps the plain read on a goodbye with fewer than three earlier caller lines',
        'keeps the plain read when the call had risk before this turn',
        'matches main without the turn, and with the flag off',
      ],
    },
  ],
};
