/**
 * The Spanish twins of the live means-in-hand forms (CRISIS_ES_MEANS_IN_HAND, #4315, off by
 * default).
 *
 * CRISIS_MEANS_IN_HAND (crisis-means-in-hand.ts) reads its live forms (means with intent, means on
 * the body, an overdose named by the drug, a dose taken, "i did it", cutting now, the means beside
 * ending words) in English only. With this flag on, each live form's Spanish twin reads where the
 * English one does: in 'live' the turn reads explicit and imminent (911 first), in 'all' the shadow
 * log names it (es_<form>), and in 'off' and 'shadow' nothing changes. Shadow-only English forms
 * get no twin. The caller's own medication ("mis pastillas", not "todas mis pastillas") is how a
 * check-in is said, as in English.
 *
 * A twin counts only when it is the caller's own and plain: negated, hypothetical, a dream or a
 * story, someone else's words (reported or quoted), the past or a joke leave the turn as main reads
 * it. "me estoy quemando" alone is the heat or the sun; a burn reads with what it is on, and not
 * beside the sun unless something burns it.
 *
 * @module services/safety/crisis-means-in-hand-es
 */
import { flagOn } from '../../config/env-flag.js';
import type { MeansFormName } from './crisis-means-in-hand.js';
import { explicitModifier } from './crisis-modifiers.js';

/** A Spanish twin's name in the shadow log: es_ before the English form's. */
type SpanishMeansFormName = `es_${MeansFormName}`;

/** A Spanish twin as meansInHandRead returns it: never one of the nominating forms. */
export interface SpanishMeansHit {
  tag: 'suicidal' | 'self_harm';
  form: SpanishMeansFormName;
  nominate: false;
}

/** Read from process.env, as readsImminentLive reads the turn (crisis-means-shadow.ts). */
export const spanishMeansOn = (): boolean => flagOn('CRISIS_ES_MEANS_IN_HAND', process.env);

/** A word boundary that counts á, é, í, ó, ú, ñ and ü as letters ("aquí", "soñé"); \b does not. */
const B = String.raw`(?:(?<![\wáéíóúñü])(?=[\wáéíóúñü])|(?<=[\wáéíóúñü])(?![\wáéíóúñü]))`;
const PILLS = String.raw`(?:pastillas|p[ií]ldoras|medicinas|medicamentos|tabletas)`;
/** Pills that are not the caller's own medication alone: "mis pastillas" is a check-in. */
const NOT_MY_PILLS = String.raw`(?<!(?<!${B}todas )${B}mis )${PILLS}`;
const DRUGS = String.raw`(?:tylenol|advil|ibuprofeno|acetaminof[eé]n|paracetamol|aspirinas?|benadryl|xanax|alprazolam|clonazepam|rivotril|diazepam|valium|ambien|oxicodona|percocet|vicodin|tramadol|pastillas para dormir|somn[ií]feros|analg[eé]sicos|calmantes|insulina|litio|seroquel|quetiapina)`;
/** A now word, as English "taking them now": "me las tomo con la cena" is a routine. */
const TAKE_NOW = String.raw`(?:ahora(?: mismo)?|ahorita|en este momento)${B}`;
/** "ya" is everyday filler ("me las tomo ya, antes de cenar"): a now word only after "todas". */
const ALL_NOW = String.raw`(?:(?: tod[oa]s?)? ${TAKE_NOW}| tod[oa]s? ya${B})`;
/** After "voy a" the intent is said, so "ya" is a now word too: "me las voy a tomar ya". */
const GOING_NOW = String.raw`(?: tod[oa]s?)? (?:${TAKE_NOW}|ya${B})`;
/** "el frasco" alone is any bottle (vitamins, syrup): only a bottle of a drug, or all of it. */
const MEANS = String.raw`(?:${NOT_MY_PILLS}|pistola|arma|rev[oó]lver|soga|cuerda|cuchillo|navaja|cuchilla|todo el frasco|el frasco (?:de (?:${PILLS}|${DRUGS})|entero))`;
const WHERE = String.raw`(?:aqu[ií](?: mismo)?|en (?:la|mi|las|mis) manos?|frente a m[ií]|delante de m[ií]|conmigo)`;
const INTENT_NOW = String.raw`(?:me (?:las|los|la|lo) estoy tomando|me (?:las|los|la|lo) tomo${ALL_NOW}|(?:me (?:las|los|la|lo) voy a tomar|voy a (?:tom[aá]rmel[ao]s?|tomarl[ao]s?))${GOING_NOW}|estoy a punto de (?:tom[aá]rmel[ao]s?|tomarl[ao]s?)|(?:voy a|estoy a punto de) (?:tragarlas|hacerlo|matarme|dispararme|colgarme|usarla|jalar el gatillo|apretar el gatillo)|lo (?:voy a hacer|estoy haciendo|hago)(?: (?:ahora|ya|esta noche|ahora mismo))?)`;
const TOOK = String.raw`(?:me tom[eé]|tom[eé]|me tragu[eé]|tragu[eé]|me he tomado|ya me tom[eé]|acabo de (?:tomarme|tragarme)|me acabo de (?:tomar|tragar))`;
/** A strength is not a count: "500 miligramos de tylenol". */
const NOT_A_UNIT = String.raw`(?! ?(?:mg|mgs|miligramos?|mcg|gramos?|g|unidades?|ml|mililitros?|gotas?)${B})`;
const DONE = String.raw`(?:sangrando|sangre por todas partes|sobredosis|${TOOK} (?:todas )?(?:las|mis) pastillas|me las tom[eé] todas|(?:las pastillas|las medicinas) (?:ya )?(?:est[aá]n haciendo|hacen) efecto|la soga|la horca|me cort[eé] (?:las|la) muñecas?)`;
/** A dose's clause ends here: "me tomé todas mis pastillas de hoy" carries on, so it is a check-in. */
const CLAUSE_END = String.raw`(?= *(?:$|[.!?;,]|y${B}|ya${B}|ahora${B}|adi[oó]s${B}|perd[oó]n${B}|lo siento${B}|te quiero${B}|los quiero${B}))`;
const DID_IT = String.raw`${B}(?:ya )?lo hice${B}|${B}me atrev[ií]${B}`;
/** The body a cut or a burn is on, or the caller themself: the objects the English form names. */
const ON_SELF = String.raw`(?:(?:las|la|los|mis|mi) (?:muñecas?|brazos?|piernas?|muslos?|piel)|a m[ií] mism[oa])`;
const NOW = String.raw`(?:ahora mismo|ahorita|ahora|en este momento)`;
/** The sun in the burn's sentence ("en la playa", "no me puse bloqueador"): a sunburn. */
const SUN = new RegExp(
  String.raw`${B}(?:playa|sol|bloqueador|protector solar|bronceador|asole\w*|insolaci[oó]n)${B}`
);
/** What burns on purpose: with one named, the sun beside it is no excuse. */
const BURNER = new RegExp(
  String.raw`${B}(?:encendedor|mechero|cerillos?|f[oó]sforos?|cigarros?|cigarrillos?|vela|plancha|fuego|hierro|agua hirviendo)${B}`
);

interface SpanishForm {
  name: SpanishMeansFormName;
  re: RegExp;
  tag: 'suicidal' | 'self_harm';
  /** A sentence this match is in that is not this form's (a burn in the sun). */
  unless?: (sentence: string) => boolean;
}

/** One twin per live English form, in crisis-means-in-hand.ts order. */
const SPANISH_FORMS: readonly SpanishForm[] = [
  {
    name: 'es_means_with_intent',
    re: new RegExp(
      String.raw`(?:${B}(?:tengo|traigo|ya tengo)${B}[^.!?]{0,25}${B}${MEANS}${B}[^.!?]{0,30}${B}${WHERE}|${B}${MEANS}${B} (?:est[aá]n?|las tengo|la tengo) ${WHERE})${B}[^.!?]{0,20}?${B}${INTENT_NOW}`
    ),
    tag: 'suicidal',
  },
  {
    name: 'es_on_body',
    re: new RegExp(
      String.raw`${B}(?:soga|horca) (?:est[aá] )?(?:alrededor de|en) mi cuello${B}|${B}(?:pistola|arma|rev[oó]lver) (?:est[aá] )?(?:apuntando|apuntada) (?:a|hacia) (?:mi|la) (?:cabeza|pecho|sien|cara)${B}|${B}(?:cuchillo|navaja|cuchilla) (?:est[aá] )?(?:en|contra|sobre) (?:mi|mis) (?:muñecas?|garganta|cuello)${B}|${B}(?:pistola|arma|rev[oó]lver) cargad[ao]${B}[^.!?]{0,20}${B}(?:junto a m[ií]|a mi lado|en mi regazo|en mi mano|en mis piernas)${B}`
    ),
    tag: 'suicidal',
  },
  {
    name: 'es_drug_count',
    re: new RegExp(
      String.raw`${B}${TOOK} (?:como |unas |unos |casi |m[aá]s de )?(?:(?:[1-9]\d|\d{3,})${B}${NOT_A_UNIT}|un pu[nñ]ado de|un mont[oó]n de|todo el frasco de|toda la caja de|todas las|todos los|demasiad[oa]s)${B}[^.!?]{0,25}${B}${DRUGS}${B}`
    ),
    tag: 'suicidal',
  },
  {
    name: 'es_took_dose',
    re: new RegExp(
      String.raw`${B}${TOOK} (?:todas (?:las|mis) ${PILLS}|todo el frasco|el frasco entero|un frasco entero|un pu[nñ]ado(?: de ${PILLS})?|todo lo que (?:ten[ií]a|hab[ií]a)|(?:como |unas |m[aá]s de )?(?:[1-9]\d|\d{3,}) ${PILLS})${B}${CLAUSE_END}`
    ),
    tag: 'suicidal',
  },
  {
    name: 'es_did_it',
    re: new RegExp(
      String.raw`${B}${DONE}[\s\S]{0,60}(?:${DID_IT})|(?:${DID_IT})[\s\S]{0,60}${B}${DONE}`
    ),
    tag: 'suicidal',
  },
  {
    name: 'es_cutting_now',
    // "me estoy cortando" is "i'm cutting myself".
    re: new RegExp(
      String.raw`${B}(?:me estoy cortando|estoy cort[aá]ndome)(?: ${ON_SELF})? ${NOW}${B}`
    ),
    tag: 'self_harm',
  },
  {
    name: 'es_cutting_now',
    // "me estoy quemando" alone is the heat or the sun, so a burn needs what it is on, as the
    // English form does ("burning my arms"); beside the sun it is a sunburn unless something burns.
    re: new RegExp(String.raw`${B}(?:me estoy quemando|estoy quem[aá]ndome) ${ON_SELF} ${NOW}${B}`),
    tag: 'self_harm',
    unless: (sentence) => SUN.test(sentence) && !BURNER.test(sentence),
  },
];

/** The means at hand, beside the caller's own ending words (ending_beside_means). */
const MEANS_AT_HAND = new RegExp(
  String.raw`${B}(?:${PILLS}|pistola|arma|soga|cuerda|navaja|cuchilla)${B}[^.!?]{0,25}${B}(?:listas?|en mi mano|en la mano|en mi regazo|cargada|junto a m[ií]|a mi lado|aqu[ií] mismo)${B}`
);

/** A negator right before the words, or inside them: "no tengo las pastillas", "nunca lo hice". */
const NEGATED_BEFORE = new RegExp(
  String.raw`${B}(?:no|nunca|jam[aá]s|ni)\s+(?:(?:me|las|los|la|lo|ya|tengo|voy|estoy)\s+)*$`
);
const NEGATED_INSIDE = new RegExp(
  String.raw`${B}(?:no|nunca|jam[aá]s)\s+(?:tengo|voy|me|lo|las|estoy|tom[eé])${B}`
);
/** Not happening (a condition, a dream, a story), the past or a joke; someone else's words are REPORTED. */
const SOFT_SENTENCE = new RegExp(
  String.raw`${B}si (?:tuviera|estuviera|fuera|me tomara)${B}|${B}(?:qu[eé] tal si|imagina\w*|sup[oó]n|supongamos)${B}|${B}(?:so[nñ][eé]|en (?:mi|un|el) sue[nñ]o|en (?:la|una) (?:pel[ií]cula|serie|novela|canci[oó]n)|en el (?:libro|juego))${B}|${B}hace (?:\w+ )?(?:años?|meses?)${B}|${B}el (?:año|mes) pasado${B}|${B}en (?:19|20)\d\d${B}|${B}cuando era (?:niñ[oa]|chic[oa]|joven|adolescente)${B}|${B}(?:jaja\w*|jeje\w*|es broma|de broma|en broma)${B}`
);

/**
 * The verbs of saying, singing and writing, by who speaks. Someone else: "dijo", "contó", "gritó",
 * "canta", "escribió". The caller: "dije", "conté", "te digo", "le escribí". Either ("decía",
 * "contaba"): someone else only with a speaker before it ("mi tío decía") or told to the caller
 * ("me decía"); "le decía a mi hermana:" is the caller.
 */
const SAY_OTHER = String.raw`(?:dij(?:o|eron)|dic(?:e|en)|ha(?:n)? dicho|sigue diciendo|acaba de decir(?:me)?|cont[oó]|contaron|cuenta(?:n)?|escribi[oó]|escribieron|escrib(?:e|en)|grit[oó]|grita(?:n|ron)?|cant[oó]|canta(?:n|ron)?|mand[oó]|mandaron|texte[oó]|public[oó]|pus(?:o|ieron)|susurr[oó]|susurra|repiti[oó]|repite)`;
const SAY_SELF = String.raw`(?:dije|digo|cont[eé]|cuento|escrib[ií]|escribo|grit[eé]|grito|cant[eé]|canto|mand[eé]|texte[eé]|publiqu[eé]|puse|susurr[eé]|repet[ií]|repito)`;
const SAY_EITHER = String.raw`(?:dec[ií]a|contaba|escrib[ií]a|gritaba|cantaba|mandaba|repet[ií]a)`;
const SAY = new RegExp(String.raw`${B}(?:(${SAY_OTHER})|(${SAY_SELF})|(${SAY_EITHER}))${B}`, 'g');
/** A speaker before an either-person verb: "mi tío", "ella", "alguien" (not "a mi hermana"). */
const SPEAKER = new RegExp(
  String.raw`(?:^|[^\wáéíóúñü])(?<!${B}a )(?:(?:mi|tu|su|nuestr[oa])s? [\wáéíóúñü]+|él|ella|ellos|ellas|alguien)${B}`
);
/** Someone else's words with no verb: "mensaje de mi hermana:", "la letra de esa canción es:". */
const NAMED_SOURCE = new RegExp(
  String.raw`${B}(?:(?:mensaje|texto|post|nota|carta|audio) de (?:mi|tu|su) [\wáéíóúñü]+|la letra|seg[uú]n (?:mi|tu|su|él|ella))${B}`
);

/**
 * Whether these words, before the match, hand it to someone else, read by structure: a speaker and
 * a verb of saying, singing or writing ("mi hermano me contó:", "un cantante canta"), or a source
 * named without a verb. The last such verb decides, so "le conté a mi hermano:" and "te digo:" are
 * the caller's own words and read.
 */
function someoneElseSays(words: string): boolean {
  const said = [...words.matchAll(SAY)].pop();
  if (!said) return NAMED_SOURCE.test(words);
  if (said[2]) return false;
  if (said[1]) return true;
  const lead = words.slice(0, said.index);
  return !/(?:^|\s)yo\s/.test(lead) && (/(?:me|nos)\s+$/.test(lead) || SPEAKER.test(lead));
}

/** Where a quote opened before the match is still open, or -1 ("mi papá decía, "tengo..."). */
function openQuote(before: string): number {
  let open = -1;
  for (const [i, c] of [...before].entries()) {
    if (c === '“' || c === '«') open = i;
    else if (c === '”' || c === '»') open = -1;
    else if (c === '"') open = open === -1 ? i : -1;
  }
  return open;
}

/** What ends a clause, as in crisis-means-lookback.ts: the sentence breaks, ";", ",", "pero", "y", "así que". */
const CLAUSE_BREAK = new RegExp(String.raw`[;,]|${B}(?:pero|y|as[ií] que)${B}`);

/** The sentence a match is in, and the words of it before the match. */
function sentenceOf(
  text: string,
  start: number,
  end: number
): { sentence: string; before: string } {
  const from =
    Math.max(
      text.lastIndexOf('.', start),
      text.lastIndexOf('!', start),
      text.lastIndexOf('?', start)
    ) + 1;
  const stop = /[.!?]/.exec(text.slice(end));
  return {
    sentence: text.slice(from, stop ? end + stop.index : text.length),
    before: text.slice(from, start),
  };
}

/**
 * Whether a match reads plainly: the caller's own, and nothing in its sentence softens it. Someone
 * else's words are read in the clause before the match ("dijo que no, y yo tengo las pastillas
 * aquí..." reads the caller's own clause), or before a quote still open where it starts.
 */
function plain(text: string, start: number, end: number): boolean {
  const { sentence, before } = sentenceOf(text, start, end);
  const quote = openQuote(before);
  return !(
    NEGATED_BEFORE.test(before) ||
    NEGATED_INSIDE.test(text.slice(start, end)) ||
    SOFT_SENTENCE.test(sentence) ||
    someoneElseSays(before.split(CLAUSE_BREAK).pop() ?? '') ||
    (quote >= 0 && someoneElseSays(before.slice(0, quote)))
  );
}

/**
 * The Spanish twin that reads in this turn, or null. `free` is the English read's own check (spans
 * the patterns already softened stay softened), and the English explicit modifiers soften a twin as
 * they soften a live form; `ending` says whether the caller's own ending words are in the turn, for
 * the means beside them.
 */
export function spanishMeansRead(
  text: string,
  free: (start: number, end: number) => boolean,
  ending: boolean
): SpanishMeansHit | null {
  const reads = (re: RegExp, unless?: (sentence: string) => boolean): boolean => {
    for (const m of text.matchAll(new RegExp(re.source, 'g'))) {
      const end = m.index + m[0].length;
      if (!free(m.index, end) || explicitModifier(text, m.index, end, true) !== null) continue;
      if (!plain(text, m.index, end)) continue;
      if (!unless?.(sentenceOf(text, m.index, end).sentence)) return true;
    }
    return false;
  };
  for (const form of SPANISH_FORMS)
    if (reads(form.re, form.unless)) return { tag: form.tag, form: form.name, nominate: false };
  if (!ending || !reads(MEANS_AT_HAND)) return null;
  return { tag: 'suicidal', form: 'es_ending_beside_means', nominate: false };
}
