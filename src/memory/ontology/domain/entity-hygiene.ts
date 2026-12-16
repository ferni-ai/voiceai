/**
 * Pure entity hygiene (#1920 junk filter + #4799 persona canon firewall) and
 * Unicode-safe entity key resolution (C2: Cyrillic, Arabic, CJK, Latin diacritics).
 *
 * Pure domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module memory/ontology/domain/entity-hygiene
 */

import { nameTokens, normalizeName, personKey, relationOf } from '../../domain/person-key.js';
import { GENERIC, PLACEHOLDER } from '../../domain/person-name.js';

export const CORE_ENTITY_TYPES = [
  'self',
  'person',
  'organization',
  'place',
  'event',
  'goal',
  'commitment',
  'value',
  'habit_pattern',
  'artifact',
  'project',
  'preference',
  'decision',
  'skill',
  'stressor_trigger',
  'health_metric',
  'financial_account',
  'belief_boundary',
  'pet',
] as const;
export type CoreEntityType = (typeof CORE_ENTITY_TYPES)[number];
const CORE_TYPE_SET: ReadonlySet<string> = new Set(CORE_ENTITY_TYPES);
export const isCoreEntityType = (value: unknown): value is CoreEntityType =>
  typeof value === 'string' && CORE_TYPE_SET.has(value);

export type EntityJunkReason =
  | 'empty'
  | 'too_long'
  | 'number'
  | 'time_expression'
  | 'pronoun'
  | 'placeholder'
  | 'filler'
  | 'request'
  | 'persona'
  | 'role_label';

export interface EntityNameOptions {
  /** Caller-stated relationship for a person ("sister", "friend"); authorizes teammate namesakes. */
  readonly statedRelation?: string | null;
}

export const MAX_ENTITY_NAME_LENGTH = 160;

/**
 * Unicode-safe folding: strips Latin combining diacritics (only after Latin base letters, so
 * Cyrillic `й` stays `й` rather than collapsing to `и`) and Arabic harakat, while preserving
 * Cyrillic, Arabic, CJK, Japanese dakuten, Hangul, and Devanagari scripts intact.
 */
export function foldUnicodeKey(input: string): string {
  const stripped = input
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/(?<=\p{Script=Latin})[\u0300-\u036f]+/gu, '')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .normalize('NFC');
  return stripped.toUpperCase().toLowerCase();
}

const UNICODE_TOKEN_RE = /[\p{L}\p{M}\p{N}]+/gu;

/** Unicode-safe folded tokens (Latin diacritics & Arabic harakat folded; Cyrillic/Arabic/CJK kept). */
function foldedUnicodeTokens(input: string): string[] {
  return foldUnicodeKey(input).match(UNICODE_TOKEN_RE) ?? [];
}

const PRONOUNS = new Set(
  'i me my mine myself you your yours yourself yourselves he him his himself she her hers herself we us our ours ourselves they them their theirs themselves it its itself this that these those who whom whose which what'.split(
    ' '
  )
);
const WEEKDAYS_AND_RELATIVE_TIMES = new Set(
  'today tomorrow yesterday tonight now later soon recently earlier morning afternoon evening night midnight noon week weekend month year decade monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun'.split(
    ' '
  )
);
const UNAMBIGUOUS_MONTHS = new Set(
  'january february july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'.split(
    ' '
  )
);
const NAME_OVERLAP_MONTHS = new Set(['march', 'april', 'may', 'june']);

const TIME_PHRASE_PATTERNS: readonly RegExp[] = [
  /^(?:this|next|last|every|past|coming|following|previous|on|by|before|after|around|at)\s+(?:morning|afternoon|evening|night|week|weekend|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|january|february|march|april|may|june|july|august|september|october|november|december|today|tomorrow|yesterday|tonight|noon|midnight)\b/i,
  /^(?:today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+(?:morning|afternoon|evening|night|noon|midnight)$/i,
  /^(?:in\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:seconds?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)(?:\s+ago|\s+from\s+now)?$/i,
  /^(?:at|around|by|before|after)?\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)$/i,
  /^\d{1,2}:\d{2}(?::\d{2})?$/,
];

const EXTRA_PLACEHOLDERS = new Set(
  'na n/a todo placeholder redacted anonymous nothing user speaker caller'.split(' ')
);
const PLACEHOLDER_PHRASES: readonly RegExp[] = [
  /^(?:n\/a|no\s+one|unknown\s+person|unspecified\s+item|the\s+user|the\s+speaker|the\s+caller)$/i,
];
const FILLER_WORDS = new Set(
  'hi hey hello hiya yo bye goodbye thanks please sorry ok okay yes no yeah yep yup nope nah huh uh uhh um umm er erm ah ahh hm hmm mm mhm oh ooh well like just really very actually basically honestly anyway maybe probably sure right cool nice good great fine'.split(
    ' '
  )
);
const ROLE_LABEL_RE =
  /\b(?:interlocutor|conversation(?:al)?\s+partner|chat\s+partner|chatbot|(?:ai|virtual|voice)\s+assistant)\b/i;
const BARE_ROLE_RE = /^(?:the\s+)?(?:assistant|ai|bot)$/i;

const UNIVERSAL_REQUEST_PATTERNS: readonly RegExp[] = [
  /^play\s+(?:some\s+|the\s+)?(?:music|jazz|songs?|tracks?|playlist|radio|podcast)/i,
  /^(?:talk|speak|chat)\s+(?:to|with)\s+(?:ferni|maya|peter|alex|jordan|nayan|joel)\b/i,
  /^set\s+(?:a|an|my|the)?\s*(?:timer|alarm|reminder)\b/i,
  /^(?:pause|stop|skip|resume|shuffle)\s+(?:the\s+)?(?:music|song|track|playlist)\b/i,
  /^turn\s+(?:it\s+)?(?:up|down|on|off)\b/i,
  /^(?:look\s+up|search\s+for)\b/i,
];
const NON_COMMITMENT_REQUEST_PATTERNS: readonly RegExp[] = [
  /^(?:call|phone|ring|text|message|facetime)\s+(?:my|me|him|her|them|mom|dad|mum)\b/i,
  /^(?:remind|wake)\s+me\b/i,
];

const FERNI_WORDS = new Set(['ferni', 'fernie', 'ferny', 'furny']);
const TEAMMATE_SOLO = new Set(
  'maya|maya santos|mya|maia|maiya|peter|peter john|pete|alex|alex chen|jordan|jordan taylor|jordon|jorden|nayan|nayan patel|naya|nyan|nian|nayon|niyan|nayun|nyon|joel|joel dickson'.split(
    '|'
  )
);
const UNSTATED_OR_AI_RELATIONS = new Set(
  'acquaintance unknown other assistant ai bot coach advisor helper persona teammate companion'.split(
    ' '
  )
);
const PURE_NUMBER_OR_PUNCT_RE = /^[\d\s.,:/#%$+()?!'"`-]+$/;
const CONTROL_CHAR_RE = /[\p{Cc}]/u;

function hasValidCallerRelation(statedRelation: string | null | undefined): boolean {
  const cleaned = statedRelation?.trim().toLowerCase() ?? '';
  return cleaned !== '' && !UNSTATED_OR_AI_RELATIONS.has(cleaned);
}

function isTimeExpression(
  trimmed: string,
  tokens: readonly string[],
  type: CoreEntityType
): boolean {
  if (TIME_PHRASE_PATTERNS.some((re) => re.test(trimmed))) return true;
  if (tokens.length !== 1) return false;
  const [only] = tokens;
  if (only === undefined) return false;
  if (WEEKDAYS_AND_RELATIVE_TIMES.has(only) || UNAMBIGUOUS_MONTHS.has(only)) return true;
  return type !== 'person' && NAME_OVERLAP_MONTHS.has(only);
}

function isPlaceholderName(trimmed: string, tokens: readonly string[]): boolean {
  const lower = trimmed.toLowerCase();
  if (
    PLACEHOLDER.has(lower) ||
    EXTRA_PLACEHOLDERS.has(lower) ||
    PLACEHOLDER_PHRASES.some((re) => re.test(trimmed))
  ) {
    return true;
  }
  return (
    GENERIC.test(trimmed) || tokens.every((t) => PLACEHOLDER.has(t) || EXTRA_PLACEHOLDERS.has(t))
  );
}

function isRequestJunk(trimmed: string, type: CoreEntityType): boolean {
  if (UNIVERSAL_REQUEST_PATTERNS.some((re) => re.test(trimmed))) return true;
  return type !== 'commitment' && NON_COMMITMENT_REQUEST_PATTERNS.some((re) => re.test(trimmed));
}

function isBlockedPersona(
  tokens: readonly string[],
  joined: string,
  opts: EntityNameOptions
): boolean {
  if (tokens.some((t) => FERNI_WORDS.has(t))) return true;
  const stripped = joined.replace(/^(?:hi|hey|hello|yo|thanks|bye)\s+/, '');
  return TEAMMATE_SOLO.has(stripped) && !hasValidCallerRelation(opts.statedRelation);
}

function classifyTokenJunk(
  trimmed: string,
  tokens: readonly string[],
  type: CoreEntityType,
  opts: EntityNameOptions
): EntityJunkReason | null {
  const joined = tokens.join(' ');
  if (isTimeExpression(trimmed, tokens, type)) return 'time_expression';
  if (tokens.every((t) => PRONOUNS.has(t))) return 'pronoun';
  if (joined === 'thank you' || tokens.every((t) => FILLER_WORDS.has(t))) return 'filler';
  if (ROLE_LABEL_RE.test(trimmed) || BARE_ROLE_RE.test(trimmed)) return 'role_label';
  if (isRequestJunk(trimmed, type)) return 'request';
  if (type === 'person' && isBlockedPersona(tokens, joined, opts)) return 'persona';
  return null;
}

/**
 * Pure domain guard (#1920 + #4799): returns the rejection reason if `rawName` is junk,
 * a pronoun, a relative/calendar time, a placeholder, a filler, a request, or persona canon,
 * or `null` when valid for `type`.
 */
export function entityRejectionReason(
  rawName: string,
  type: CoreEntityType,
  opts: EntityNameOptions = {}
): EntityJunkReason | null {
  const trimmed = rawName.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return 'empty';
  if (trimmed.length > MAX_ENTITY_NAME_LENGTH) return 'too_long';
  if (PURE_NUMBER_OR_PUNCT_RE.test(trimmed)) return 'number';
  if (type === 'self') return null;

  const tokens = foldedUnicodeTokens(trimmed);
  if (isPlaceholderName(trimmed, tokens)) return 'placeholder';
  if (tokens.length === 0) return 'empty';
  return classifyTokenJunk(trimmed, tokens, type, opts);
}

/** True when `rawName` passes Invariants E1 (junk filter #1920) and E2 (persona firewall #4799). */
export function isValidEntityName(
  rawName: string,
  type: CoreEntityType,
  opts: EntityNameOptions = {}
): boolean {
  return entityRejectionReason(rawName, type, opts) === null;
}

/**
 * Unicode-safe canonical key resolution (C2 + Invariant E3):
 * - `self` -> `"self"`
 * - `person` relation mentions ("my mom", "Dad") -> `"person:rel:mother"`, `"person:rel:father"`
 * - Any script (Latin diacritics, Cyrillic, Arabic, CJK, Hangul, Devanagari) -> `"<type>:<folded>"`
 */
export function resolveEntityKey(type: CoreEntityType, rawName: string): string | null {
  if (type === 'self') return 'self';
  const trimmed = rawName.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  if (type === 'person') {
    const pKey = personKey(trimmed);
    if (pKey.startsWith('rel:')) return `person:rel:${pKey.slice(4).replace(/\s+/g, '-')}`;
  }
  const tokens = foldedUnicodeTokens(trimmed);
  if (tokens.length > 0) return `${type}:${tokens.join('-')}`;
  const fallback = normalizeName(trimmed).replace(/\s+/g, '-');
  return fallback ? `${type}:${fallback}` : null;
}

/** Builds deduplicated Unicode-safe search tokens from `canonicalName` and `aliases`. */
export function buildEntitySearchTokens(
  canonicalName: string,
  aliases: readonly string[] = []
): string[] {
  const seen = new Set<string>();
  const addFrom = (text: string): void => {
    for (const token of nameTokens(text)) seen.add(token);
    for (const token of foldedUnicodeTokens(text)) seen.add(token);
    const rel = relationOf(text);
    if (rel) {
      for (const token of foldedUnicodeTokens(rel)) seen.add(token);
    }
  };
  addFrom(canonicalName);
  for (const alias of aliases) addFrom(alias);
  return [...seen];
}

/** Normalizes and deduplicates aliases by folded key, excluding the canonical name itself. */
export function normalizeEntityAliases(
  canonicalName: string,
  aliases: readonly string[]
): string[] {
  const canonicalFolded = foldedUnicodeTokens(canonicalName).join(' ');
  const seen = new Set<string>(canonicalFolded ? [canonicalFolded] : []);
  const out: string[] = [];
  for (const raw of aliases) {
    const cleaned = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length > MAX_ENTITY_NAME_LENGTH) continue;
    const key = foldedUnicodeTokens(cleaned).join(' ') || normalizeName(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}
