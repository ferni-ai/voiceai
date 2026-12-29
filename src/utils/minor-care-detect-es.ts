/**
 * The Spanish twin of statesUnder18's stated-age rules (MINOR_CARE_SPANISH_AGE, #4060, off by
 * default). Without it "tengo 14 años y quiero matarme" added no youth line and held no memory,
 * while "I'm 14 years old and I want to kill myself" did.
 *
 * What counts, as in English: the caller's own present age under 18, said with "años" ("tengo 14
 * años", "solo tengo quince años"), a birthday just had or coming ("cumplí 15", "voy a cumplir
 * 16"), or a bare "tengo 14" / "14." answering "¿cuántos años tienes?". What never counts: a
 * duration ("tengo 14 años trabajando aquí", "tengo 15 años de casado"), the past ("cuando tenía
 * 14 años"), someone else ("mi hijo tiene 14 años"), a condition ("si tuviera 15") or a laugh.
 *
 * @module utils/minor-care-detect-es
 */
import { flagOn } from '../config/env-flag.js';

const WORD_AGES: Record<string, number> = {
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciséis: 16,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
};
const AGE = String.raw`(\d{1,2}|${Object.keys(WORD_AGES).join('|')})`;
/** A letter, accented ones too: JS's own \b never matches after "años". */
const L = String.raw`[\p{L}\p{N}_]`;
const END = String.raw`(?!${L})`;
const START = String.raw`(?<!${L})`;
/** "solo", "apenas", "ya": said between "tengo" and the age. */
const ONLY = String.raw`(?:(?:solo|sólo|solamente|apenas|nada más|nomás|ya|como|casi) )?`;
/** "años" and the words after it that make it a duration, not an age: "de casado", "trabajando" ("de edad" is still an age). */
const YEARS = String.raw`(?:años|añitos)${END}`;
const DURATION = String.raw`(?! (?:de(?! edad${END})|del|en|con|sin|trabajando|viviendo|estudiando|haciendo|esperando|casad\w*|aquí|acá|allí|ahí|juntos|juntas|que|dando|sufriendo|luchando|cuidando|así|más|menos)${END})`;
/** Never the past or a condition: "cuando tengo 14 años" is a story, "si tuviera 15" a wish. */
const NOT_STORY = String.raw`(?<!${START}(?:cuando|si|como si) )`;
/** "tengo 14 años", "solo tengo quince años", "yo tengo 13 años". */
const HAVE_YEARS = new RegExp(
  String.raw`${NOT_STORY}${START}tengo ${ONLY}${AGE} ${YEARS}${DURATION}`,
  'giu'
);
/** Not "cumplí 15 días sin fumar": a count, not a birthday. */
const NOT_COUNT = String.raw`${END}(?! (?:días|meses|semanas|horas|minutos)${END})`;
/** "cumplí 15", "acabo de cumplir 16 años": the age they are now. */
const TURNED = new RegExp(
  String.raw`${NOT_STORY}${START}(?:(?:ya |apenas |recién )?cumplí|acabo de cumplir) ${AGE}${NOT_COUNT}`,
  'giu'
);
/** "voy a cumplir 17", "cumplo 18 en marzo": a year younger now, as "turning 18" is in English. */
const TURNING = new RegExp(
  String.raw`${NOT_STORY}${START}(?:voy a cumplir|cumplo) ${AGE}${NOT_COUNT}`,
  'giu'
);
/** A bare "tengo 14" or "14." when Ferni just asked the caller's age. */
const BARE = new RegExp(
  String.raw`^\s*(?:(?:pues|bueno|este|eh|mmm|sí|yo)[,\s]+)*(?:tengo ${ONLY})?${AGE}(?: ${YEARS})?\s*[.!]*\s*$`,
  'iu'
);
/** Ferni's line asked how old the caller is, in Spanish. */
const ASKED_AGE = /\b(?:cu[aá]ntos años tienes|qu[eé] edad tienes|tu edad)/i;
/** A laugh or a joke: "tengo 15 años jaja". */
const LAUGH =
  /(?<![\p{L}])(?:ja(?:ja)+\w*|je(?:je)+\w*|js(?:js)+|xd+|es broma|de broma)(?![\p{L}])/iu;

const ageOf = (word: string): number => WORD_AGES[word.toLowerCase()] ?? Number(word);

function anyAge(re: RegExp, text: string, under: number): boolean {
  for (const m of text.matchAll(re)) {
    const age = ageOf(m[1] ?? '');
    if (age >= 6 && age < under) return true;
  }
  return false;
}

/** Whether MINOR_CARE_SPANISH_AGE is on: statesUnder18 then reads Spanish too. */
export const spanishAgeOn = (env: Record<string, string | undefined> = process.env): boolean =>
  flagOn('MINOR_CARE_SPANISH_AGE', env);

/** The caller says in Spanish, about themselves, that they are under 18. `asked` is Ferni's last line. */
export function statesUnder18Es(text: string, asked?: string): boolean {
  const t = text.toLowerCase();
  if (LAUGH.test(t)) return false;
  if (anyAge(HAVE_YEARS, t, 18) || anyAge(TURNED, t, 18) || anyAge(TURNING, t, 19)) return true;
  if (!asked || !ASKED_AGE.test(asked)) return false;
  const bare = BARE.exec(t);
  return bare !== null && ageOf(bare[1] ?? '') >= 6 && ageOf(bare[1] ?? '') < 18;
}
