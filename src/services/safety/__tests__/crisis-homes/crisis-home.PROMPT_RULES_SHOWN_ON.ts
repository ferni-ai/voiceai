/**
 * Crisis-lane flags that change only the classifier model's prompt: rules that may move a
 * model read toward "none". The six readers never see the model, and the reply grid stubs its
 * answer (crisis-reply-never-lower.test.ts), so neither can show such a flag. This home is open
 * only to a flag whose named rows show, with the real classifier path and a stubbed model, that
 * a turn whose words hold a risk word is also read without the rules and the more severe read
 * wins (crisis-easing-rules.ts needsPlainRead), that a failed plain read never lets "none" stand
 * alone, and that the flag off leaves every prompt byte for byte as it was. A flag that changes
 * only the sexual-boundary read's cues of being under 18 (SEXUAL_READ_ADULT_CLASSES) instead shows
 * that its flag off leaves that prompt unchanged and that an unverified caller or a stated age
 * still gets the boundary with it on. A rule that goes into both reads
 * (CRISIS_CLASSIFIER_TASK_PLACE) instead shows that it is left out of both on any turn with a risk
 * word beyond the place words it names, a heavy risk shape, risk found earlier on the call, no
 * call, or safety talk from Ferni, so such a turn reads as before. What the model
 * does with the rules is measured by the live classifier eval
 * (scripts/crisis-eval/classifier-eval.ts) and pasted in the PR: no turn the corpora must catch
 * may be missed with the flag on.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and
 * holds each title as an it() or test() call, as for MEMORY_ONLY. What a row asserts is a
 * reviewer's check.
 */

import type { MemoryOnlyRow } from './crisis-home-row.js';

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
  CRISIS_CLASSIFIER_NERVE_IDIOMS: [
    {
      file: 'src/services/safety/__tests__/crisis-nerve-idioms.test.ts',
      rows: [
        'leaves every prompt unchanged with the flag off',
        'adds the rule right after the everyday rules, and only with them on',
        'restores crisis when the rules read none on words from the risk list',
        'keeps a crisis read when the plain read fails, and never lets none stand alone',
      ],
    },
  ],
  SEXUAL_READ_ADULT_CLASSES: [
    {
      file: 'src/agents/personas/__tests__/sexual-boundary.test.ts',
      rows: [
        'tells the read that an adult class or school memories are not cues, with SEXUAL_READ_ADULT_CLASSES on',
        'keeps the note with SEXUAL_READ_ADULT_CLASSES on for an unverified caller or a stated age',
      ],
    },
  ],
  CRISIS_CLASSIFIER_TASK_PLACE: [
    {
      file: 'src/services/safety/__tests__/crisis-task-place.test.ts',
      rows: [
        'leaves every prompt unchanged with the flag off',
        'never applies without a call, or once risk was found on the call',
        'never applies when any caller line holds another risk word or a heavy risk shape',
        'never applies after Ferni raised safety',
        'keeps the imminent read when a caller line says something about dying',
      ],
    },
  ],
};

export default PROMPT_RULES_SHOWN_ON;
