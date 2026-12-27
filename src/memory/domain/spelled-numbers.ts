/**
 * Numbers as they are said on a call: "three nights" and "3 nights" are the same number.
 * Shared by the checks that a stored fact's numbers are ones the caller said.
 *
 * @module memory/domain/spelled-numbers
 */
/** The digit runs in a text. */
export const numbersIn = (text: string): string[] => text.match(/\d+/g) ?? [];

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
export function spelledAsDigits(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(?:a )?dozen\b/g, '12')
    .replace(COMPOUND, (_, tens: string, unit: string) => String(numberOf(tens) + numberOf(unit)))
    .replace(WORD, (word) => String(numberOf(word)));
}
