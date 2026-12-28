/**
 * Text folding and a light stemmer for matching forget requests to memories
 * (forgotten.ts forgetTokens / isForgotten, shared by every recall
 * reader: facts, open threads, episode quotes, call summaries).
 *
 * The tokenizer kept a-z0-9 only and dropped a plural "s", so a forgotten
 * topic could still come back in another form: "Zoë" read as "zo" and never
 * matched "Zoe", a decomposed "José" missed a composed one, "divorce" missed
 * "divorcing", "babies" missed "baby", and "ex-wife" missed "exwife". Both
 * sides are now folded the same way: compatibility-decomposed with accents
 * removed, curly apostrophes made straight, a hyphen inside a word joined
 * ("ex-wife" = "exwife"), and each word stemmed. Synonyms and nicknames
 * ("Bob" for "Robert") are out of scope.
 *
 * Words are read in any script. While only a-z0-9 counted, "forget Ольга" and
 * "forget 李明" had no words, so nothing was forgotten, and "Łukasz" read as
 * "ukasz". A script written without spaces, or with endings joined to the name
 * (Chinese, Japanese, Thai, Korean, ...), gives no word boundaries to go by, so
 * a topic in one is found anywhere inside a word (holdsWord). Out of scope: a
 * name in one script against the same name in another ("Olga" for "Ольга"), and
 * case endings in Cyrillic and the like ("Ольгу").
 *
 * @module memory/domain/forget-tokens
 */

/** Letters with no accent to take off that people type as plain ones: "Łukasz" is "Lukasz". */
const PLAIN_LETTER: Record<string, string> = {
  ł: 'l',
  đ: 'd',
  ð: 'd',
  ħ: 'h',
  ı: 'i',
  ø: 'o',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
};

function plainLetter(letter: string): string {
  const lower = letter.toLowerCase();
  const plain = PLAIN_LETTER[lower] ?? letter;
  return lower === letter ? plain : plain.toUpperCase();
}

/** Accents and optional vowel points, but not the vowel signs that spell a word in Indic,
 * Thai, Khmer or Burmese script, nor a kana's voicing: without those two names read alike. */
const ACCENTS = /(?![\u0900-\u109f\u1780-\u17ff]|\u3099|\u309a)\p{M}/gu;

/** Accents removed (NFKD), straight apostrophes, hyphens inside words joined; case kept. */
export function foldCase(text: string): string {
  return text
    .normalize('NFKD')
    .replace(ACCENTS, '')
    .normalize('NFC')
    .replace(/[łđðħıøßæœþ]/giu, plainLetter)
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/([A-Za-z])[-\u2010\u2011\u2013](?=[A-Za-z])/g, '$1');
}

/** foldCase, lower case. */
export function foldText(text: string): string {
  return foldCase(text).toLowerCase();
}

/** A letter of a script whose words run together, or take their endings with no space. */
const JOINED =
  '[ー\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]';
const JOINED_WORD = new RegExp(`^${JOINED}+$`, 'u');
const WORD = new RegExp(
  `${JOINED}+|(?!${JOINED})[\\p{L}\\p{N}](?:(?!${JOINED})[\\p{L}\\p{M}\\p{N}'])*`,
  'gu'
);

/** True for a word in a script that gives no word boundaries: one letter can be a whole name. */
export const isJoinedWord = (word: string): boolean => JOINED_WORD.test(word);

/** Whether `words` has `word`: whole, or inside another for a script without word boundaries. */
export function holdsWord(words: ReadonlySet<string>, word: string): boolean {
  if (words.has(word)) return true;
  return isJoinedWord(word) && [...words].some((w) => w.includes(word));
}

/**
 * The words of `text` as the forget matcher reads them: folded, "'s"
 * dropped, numbers written with spaces or dashes joined. `plain` marks a
 * word the stemmer must leave alone: a capitalized word (a name: "James"
 * is not "jam") or one of four letters or fewer ("news" is not "new").
 */
export function foldedWords(text: string): Array<{ word: string; plain: boolean }> {
  const joined = foldCase(text).replace(/(\d)[\s().-]+(?=\d)/g, '$1');
  const words = joined.match(WORD) ?? [];
  return words.map((w) => {
    const word = w.toLowerCase().replace(/'s$/, '').replace(/'/g, '');
    return { word, plain: /^\p{Lu}/u.test(w) || word.length <= 4 };
  });
}

/**
 * The tokenizer before 2026-10-11, kept because topics stored by it are
 * still read: "Zoë" was stored as "zo" and "babies" as "babie". A stored
 * topic's words are compared as stored against a memory read this way.
 */
export function legacyForgetTokens(text: string, skip: ReadonlySet<string>): string[] {
  const joined = text.toLowerCase().replace(/(\d)[\s().-]+(?=\d)/g, '$1');
  const words = joined.match(/[a-z0-9][a-z0-9']*/g) ?? [];
  const out = words
    .map((w) => w.replace(/'s$/, ''))
    .filter((w) => w.length >= 2 && !skip.has(w))
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w));
  return [...new Set(out)];
}

const UNDOUBLE = /([b-df-hj-kmnp-rtv-y])\1$/;

function stemOnce(w: string): string {
  if (w.length <= 4 || /\d/.test(w)) return w;
  // babies, studied, cookie: one stem ("baby", "study", "cooky") for -ies, -ied, -ie.
  if (/(?:ies|ied)$/.test(w)) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ie')) return `${w.slice(0, -2)}y`;
  if (/[^sui]s$/.test(w)) return w.slice(0, -1);
  for (const suffix of ['ing', 'ed']) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      const base = w.slice(0, -suffix.length);
      return UNDOUBLE.test(base) ? base.slice(0, -1) : base;
    }
  }
  if (w.endsWith('e')) return w.slice(0, -1);
  return w;
}

/**
 * A light suffix stripper ("babies" = "baby", "studied" = "studies",
 * "divorcing" = "divorce" = "divorc"), run until nothing changes, so a stem
 * stems to itself. Words of four letters or fewer are left alone.
 */
export function stem(word: string): string {
  let w = word;
  for (;;) {
    const next = stemOnce(w);
    if (next === w) return w;
    w = next;
  }
}
