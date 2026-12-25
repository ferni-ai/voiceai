/**
 * The words in a sentence that carry meaning, for overlap checks between what someone said and
 * what they meant to do (commitment follow-ups, promise follow-through, small-win intentions).
 *
 * @module services/trust-systems/meaningful-words
 */

const STOP = new Set(
  (
    'the and for you your yours that this with what how did does going gonna was were are ' +
    "have has had just been about when they them there their its it's get got out " +
    'some any all can could would should will shall like really very also still yet back ' +
    'into onto from then than but not too our ours his her him she who why where'
  ).split(' ')
);

/** The words in `text` that carry meaning (lowercase, `minLength`+ letters, no stopwords). */
export function meaningfulWords(text: string, minLength = 3): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/’/g, "'")
      .split(/[^a-zÀ-ɏ']+/)
      .map((w) => w.replace(/^'+|'+$/g, ''))
      .filter((w) => w.length >= minLength && !STOP.has(w))
  );
}
