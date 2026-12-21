/**
 * What deep extraction's self-questioning pass adds is kept only when the caller said it
 * (REFINE_FACTS_CALLER_BACKED, #4580).
 *
 * The pass (deep-extraction-worker.ts) is asked for "implicit facts": emotional states, time
 * relationships, cause and effect. Its facts replaced the extracted ones and were stored and
 * recalled on the next call with no check against the caller's lines, so a detail they never
 * gave (an age, how long a shift runs) could come back as theirs.
 *
 * A fact the pass added is backed when every word its value is about is one the caller said
 * (caller-assertions.ts saidByCaller, the check summaries already pass) and every number in it
 * is one they said, since that check reads words only. Spelled numbers count as digits on both
 * sides ("three nights" backs "3 nights"). The caller's lines are the job's: every line of the
 * turns batched into it, which is all the pass read. Facts the first extraction found are never
 * touched, in any mode.
 *
 * - off: as main.
 * - shadow: every fact is kept; the counts are logged.
 * - on: an added fact that isn't backed is dropped.
 *
 * The log carries counts only, never a fact or a caller's word.
 *
 * @module memory/dynamic/refine-caller-backed
 */
import { flagModeOf, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { saidByCaller } from '../caller-assertions.js';

const log = createLogger({ module: 'refine-caller-backed' });

/** The parts of an extracted fact (deep-extraction-worker.ts ExtractedFact) this reads. */
interface RefinedFact {
  entityName: string;
  key: string;
  value: string;
}

/** The same fact, as the first extraction or the pass wrote it: entity, key and value. */
const factKey = (f: RefinedFact): string =>
  [f.entityName, f.key, f.value]
    .map((part) =>
      String(part ?? '')
        .trim()
        .toLowerCase()
    )
    .join('|');

const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? [];

const UNITS = (
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
  'fifteen sixteen seventeen eighteen nineteen'
).split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SPELLED = new Map<string, number>([
  ...UNITS.map((w, n): [string, number] => [w, n]),
  ...TENS.map((w, i): [string, number] => [w, 20 + 10 * i]),
]);
const COMPOUND = new RegExp(`\\b(${TENS.join('|')})[- ](${UNITS.slice(1, 10).join('|')})\\b`, 'g');
const WORD = new RegExp(`\\b(${[...SPELLED.keys()].join('|')})\\b`, 'g');

const numberOf = (word: string): number => SPELLED.get(word) ?? 0;

/** Spelled numbers as digits: "three" is 3, "twenty-five" 25, "a dozen" 12. */
function spelledAsDigits(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(?:a )?dozen\b/g, '12')
    .replace(COMPOUND, (_, tens: string, unit: string) => String(numberOf(tens) + numberOf(unit)))
    .replace(WORD, (word) => String(numberOf(word)));
}

/** Every word the value is about, and every number in it, came from the caller's lines. */
function backed(fact: RefinedFact, callerLines: string): boolean {
  const value = spelledAsDigits(String(fact.value ?? ''));
  const said = new Set(numbersIn(callerLines));
  return saidByCaller(value, [callerLines]) && numbersIn(value).every((n) => said.has(n));
}

/**
 * The facts to keep from the pass: `refined` as returned, less (with the flag on) the facts it
 * added that the caller's lines don't back. `first` is what the pass was given: the first
 * extraction's facts and the job's caller lines (all the batched turns, joined).
 */
export function callerBackedFacts<F extends { entityName: string; key: string; value: string }>(
  first: { facts: readonly F[]; transcript: string },
  refined: F[],
  env: Env = process.env
): F[] {
  const mode = flagModeOf('REFINE_FACTS_CALLER_BACKED', env);
  if (mode === 'off') return refined;
  const found = new Set(first.facts.map(factKey));
  const added = refined.filter((f) => !found.has(factKey(f)));
  const callerLines = spelledAsDigits(first.transcript);
  const unbacked = new Set(added.filter((f) => !backed(f, callerLines)));
  log.info(
    {
      mode,
      refineAdded: added.length,
      refineBacked: added.length - unbacked.size,
      refineWouldDrop: unbacked.size,
    },
    'REFINE_FACTS_CALLER_BACKED'
  );
  return mode === 'on' ? refined.filter((f) => !unbacked.has(f)) : refined;
}
