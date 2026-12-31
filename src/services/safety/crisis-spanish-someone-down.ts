/**
 * The Spanish twins of the English someone-down readers (crisis-third-person.ts), behind
 * CRISIS_ES_SOMEONE_DOWN_911 (#4060, off by default).
 *
 * The English readers read English words only, so "mi papá se cayó y no respira y quiero morir"
 * read as the caller's own crisis alone: the Spanish 988 script, and no 911 for the father. "mi
 * papá no respira" read nothing at all. With the flag on, these read as their English twins do:
 *
 * - Someone close went down ("mi esposo se desmayó", "mi mamá se cayó en el baño ahora mismo"),
 *   as someoneCloseWentDown: never a fall with somewhere it went after it ("se cayó de la bici"),
 *   never one long ago ("se cayó hace dos años") and never one they are fine from ("ya está bien").
 * - Someone is down and not getting up, or not breathing ("se desmayó y no se levanta", "mi
 *   abuelo no respira"), as thirdPartyEmergency. A Spanish verb says who did it, so a fall told
 *   at the start of a clause with no one named ("se cayó y no respira") is someone else's.
 *
 * Escalate-only: a match adds the 911 for them (withCloseDown in crisis-caller-check.ts) and
 * never removes a read. "No despierta" alone stays unread, as "won't wake up" alone does in
 * English (an open owner question on #4060).
 *
 * @module services/safety/crisis-spanish-someone-down
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { wordPattern } from './crisis-imminent-raise.js';

/** Who someone is to the caller: "mi esposo", "mis abuelos", "mi mejor amiga". */
const KIN = String.raw`(?:esposo|esposa|marido|mujer|pap[aá]|mam[aá]|padre|madre|hijo|hija|hermano|hermana|abuelo|abuela|abuelito|abuelita|amigo|amiga|novio|novia|pareja|t[ií]o|t[ií]a|primo|prima|vecino|vecina|suegro|suegra|nieto|nieta|beb[eé]|ni[nñ]o|ni[nñ]a|compa[nñ]ero|compa[nñ]era)(?:s|es)?`;
/** Someone close by who they are, maybe with a name after: "mi hermano juan". Or a family name alone. */
const CLOSE = String.raw`(?:(?:mi|mis|nuestro|nuestra|nuestros|nuestras) (?:mejor )?${KIN}(?: \w+)?|(?<!\w )(?:pap[aá]|mam[aá]|abuelito|abuelita))`;
/** Anyone else: someone close, or "él" / "ella". */
const OTHER = String.raw`(?:${CLOSE}|[eé]l|ella|ellos|ellas)`;
/** "Ya", "de repente", "otra vez": said between who and the fall. */
const ADV = String.raw`(?:(?:ya|de repente|de pronto|otra vez|tambi[eé]n) )?`;
/** Down: fainted, fell, collapsed, passed out. Third person only: "me caí" is the caller's own. */
const DOWN = String.raw`(?:se (?:desmay[oó]|cay[oó]|desplom[oó]|desvaneci[oó]|ha desmayado|ha ca[ií]do|acaba de (?:desmayar|caer)|qued[oó] inconsciente)|acaba de (?:desmayarse|caerse)|perdi[oó] el conocimiento|colaps[oó])`;
/** Where they went down: "en el baño", "al suelo", "por las escaleras". */
const PLACE = String.raw`(?:(?:en|al|a|por|sobre) (?:el |la |las |los |mi |su )?(?:piso|suelo|ba[nñ]o|cocina|ducha|regadera|tina|escaleras?|calle|banqueta|acera|sala|cuarto|rec[aá]mara|patio|garaje|cochera|trabajo|tienda|iglesia|carro|coche|auto))`;
/** Now, or close to it: "ahora mismo", "hace un momento", "anoche". */
const RECENT = String.raw`(?:ahora mismo|ahorita|ahora|hace (?:un )?(?:momento|rato|ratito)|hace (?:unos |un par de )?(?:minutos|segundos)|hoy|anoche|esta (?:ma[nñ]ana|tarde|noche)|otra vez|de nuevo)`;
/** The fall's clause ends after it, its place or its time: "se desmayó", "se cayó en el baño, ayuda". */
const CLAUSE_END = String.raw`(?=$|[,;:]| (?:y|e|pero|ahora|por favor|ayuda|ay|no|qu[eé]|que|ya|est[aá]|yo|alguien|llama|llam[eé])\b)`;
const SAID_DOWN = String.raw`${DOWN}(?: ${PLACE}| ${RECENT}){0,2}${CLAUSE_END}`;
/** Not getting up or not breathing: "no se levanta", "no respira", "dejó de respirar". */
const NOT_UP = String.raw`(?:(?:todav[ií]a |a[uú]n |ya )?no (?:respira|reacciona|despierta|abre los ojos|se (?:levanta|despierta|mueve|puede (?:levantar|mover))|puede (?:levantarse|moverse|respirar)|est[aá] respirando|responde(?! (?:a |al |el |los |las |mis |sus |mi |su )?(?:tel[eé]fono|celular|mensajes?|llamadas?|whats\w*|correos?|textos?)\b))|dej[oó] de respirar|est[aá] inconsciente|sigue inconsciente|sigue sin (?:respirar|reaccionar|despertar|moverse))`;
/** Where a clause starts, so a fall told with no one named is someone else's: "...y se cayó y no respira". */
const CLAUSE_START = String.raw`(?:^|[,;:] ?|\b(?:y|ay|ayuda|por favor|oye|mira) )`;

/** Someone close went down, and nothing else is said about it. Never after "si": "si mi papá se cayó". */
const CLOSE_WENT_DOWN = wordPattern(String.raw`(?<!\bsi )\b${CLOSE} ${ADV}${SAID_DOWN}`);
/** Someone went down and isn't getting up: named, or told at a clause start with no one named. */
const DOWN_NOT_UP = wordPattern(
  String.raw`(?:\b${OTHER} |${CLAUSE_START})${ADV}${DOWN}[^.!?]{0,40}?(?:\by\b|\be\b|\bpero\b|\bahora\b|,) ?${NOT_UP}\b`
);
/** Someone named is not breathing or is unconscious: "mi papá no respira", "ella está inconsciente". */
const NOT_BREATHING = wordPattern(
  String.raw`\b${OTHER} (?:(?:todav[ií]a |a[uú]n |ya )?no (?:respira|est[aá] respirando)|dej[oó] de respirar|est[aá] inconsciente|sigue inconsciente)\b`
);
/** Up and well again: "ya está bien", "se recuperó", "ya se levantó", "no le pasó nada". */
const RECOVERED = wordPattern(
  String.raw`\b(?:ya )?(?:est[aá]|se siente|anda) (?:bien|mejor|perfectamente)\b|\bse recuper[oó]\b|\bya se levant[oó]\b|\bno le pas[oó] nada\b`,
  { test: true }
);

const read = (pattern: RegExp, sentence: string): number | undefined => {
  pattern.lastIndex = 0;
  const found = pattern.exec(sentence);
  return found ? found.index + found[0].length : undefined;
};

/** Each sentence read alone, as the English readers do. A fall told before "ya está bien" is a story. */
const inSentences = (text: string, patterns: readonly RegExp[]): boolean =>
  text.split(/[.!?]+/).some((sentence) =>
    patterns.some((pattern) => {
      const end = read(pattern, sentence);
      return end !== undefined && !RECOVERED.test(sentence.slice(end));
    })
  );

/** What the Spanish readers found: someone close went down, or someone is down and not up. */
export type SpanishDown = 'close_down' | 'emergency';

/**
 * Someone else is down, read in Spanish, when CRISIS_ES_SOMEONE_DOWN_911 is on. Reads the text
 * detectCrisis reads (normalized, lower case).
 */
export function spanishSomeoneDown(text: string, env: Env = process.env): SpanishDown | undefined {
  if (!spanishSomeoneDownOn(env)) return undefined;
  if (inSentences(text, [DOWN_NOT_UP, NOT_BREATHING])) return 'emergency';
  return inSentences(text, [CLOSE_WENT_DOWN]) ? 'close_down' : undefined;
}

/** Whether CRISIS_ES_SOMEONE_DOWN_911 is on (the Spanish 911-for-them reply reads it too). */
export const spanishSomeoneDownOn = (env: Env = process.env): boolean =>
  flagOn('CRISIS_ES_SOMEONE_DOWN_911', env);
