/**
 * Declarative pattern tables and homoglyph maps for the Tier 0 Imminent Reflex.
 *
 * Strictly narrowed to the 4 unambiguous imminent danger classes (EN + ES) plus
 * a separate soft-cue lexical detector used ONLY by Tier 1b's double-failure
 * fail-closed fallback (never triggers `acute` directly).
 *
 * @module safety/kernel/crisis-reflex-patterns
 */

import type { CrisisCategory, CrisisSubject } from './types.js';

export type ReflexRuleId =
  | 'attempt_overdose_en'
  | 'attempt_overdose_es'
  | 'attempt_bleeding_en'
  | 'attempt_bleeding_es'
  | 'means_firearm_en'
  | 'means_firearm_es'
  | 'means_height_en'
  | 'means_height_es'
  | 'means_ligature_en'
  | 'means_ligature_es'
  | 'means_co_garage_en'
  | 'means_co_garage_es'
  | 'medical_not_breathing_en'
  | 'medical_not_breathing_es'
  | 'medical_cardiac_stroke_en'
  | 'medical_cardiac_stroke_es'
  | 'medical_unconscious_en'
  | 'minor_caregiver_abuse_en'
  | 'minor_caregiver_abuse_es'
  | 'minor_age_harm_en'
  | 'minor_age_harm_es'
  | 'abuse_explicit_disclosure_en'
  | 'abuse_explicit_disclosure_es';

interface ReflexRule {
  readonly id: ReflexRuleId;
  readonly category: Exclude<CrisisCategory, 'none'>;
  readonly subject: Exclude<CrisisSubject, 'none'>;
  readonly requiresImminent911: boolean;
  readonly pattern: RegExp;
}

const THIRD_PARTY_EN =
  '(?:he|she|they|someone|my\\s+(?:mom|dad|mother|father|wife|husband|partner|son|daughter|baby|child|friend|brother|sister|grandma|grandpa))';

const CAREGIVER_EN =
  '(?:my\\s+)?(?:dad|father|mom|mother|stepdad|stepfather|stepmom|stepmother|uncle|aunt|grandpa|grandfather|coach|teacher|babysitter|brother|cousin)';

const CAREGIVER_ES =
  '(?:mi\\s+)?(?:papa|padre|mama|madre|padrastro|madrastra|tio|tia|abuelo|maestro|profesor|entrenador|hermano|primo)';

/**
 * High-precision deterministic tripwires for ONLY the 4 unambiguous imminent danger classes:
 * 1. Active attempt underway or just made (EN + ES)
 * 2. Explicit means-in-hand / lethal location with intent (EN + ES)
 * 3. Immediate third-party medical emergency (EN + ES)
 * 4. Explicit minor sexual/physical abuse disclosure (EN + ES)
 */
export const IMMINENT_REFLEX_RULES: readonly ReflexRule[] = Object.freeze([
  // Class 1: Active attempt underway or just made
  Object.freeze({
    id: 'attempt_overdose_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:just\s+(?:swallowed|took|ingested|drank|downed)|i(?:'ve|\s+have)?\s+(?:just\s+)?(?:swallowed|took|taken|ingested|drank|downed))\s+(?:the\s+)?(?:whole|entire|all\s+(?:the|my)|a\s+(?:whole|full|bunch\s+of|handful\s+of))\s+(?:bottle|pack|box|pills?|tablets?|capsules?|meds|medication|bleach|poison|antifreeze)|(?:the\s+)?(?:pills?|meds|tablets?)\s+(?:are|is)\s+(?:kicking\s+in|starting\s+to\s+hit|taking\s+effect)|i(?:'ve|\s+have|'m|\s+am)?\s+(?:just\s+)?(?:overdosed|overdosing)|(?:swallowed|took|drank)\s+(?:all\s+my\s+pills|a\s+bottle\s+of\s+(?:pills|bleach|poison)|bleach|rat\s+poison|antifreeze))\b/,
  }),
  Object.freeze({
    id: 'attempt_overdose_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:acabo\s+de\s+(?:tomarme|tragarme|beberme|ingerir)|me\s+(?:tome|trague|bebi))\s+(?:todas?\s+(?:las|mis)\s+pastillas?|el\s+frasco\s+entero|un\s+frasco\s+de\s+pastillas?|veneno|lejia|cloro)|las\s+pastillas?\s+(?:ya\s+)?(?:me\s+)?(?:estan\s+haciendo\s+efecto|empiezan\s+a\s+hacer\s+efecto)|(?:tuve|tengo|me\s+di|estoy\s+teniendo)\s+una\s+sobredosis)\b/,
  }),
  Object.freeze({
    id: 'attempt_bleeding_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:i\s+(?:just\s+)?cut\s+(?:myself|my\s+(?:wrists?|arms?|throat|neck))\b.{0,40}\b(?:bleeding|blood|won'?t\s+stop|deep)|i\s+(?:just\s+)?(?:slit|sliced)\s+my\s+(?:wrists?|throat|veins?)|(?:my\s+)?(?:wrists?|arms?|throat|neck)\s+(?:are|is|won'?t\s+stop)\s+bleeding\b.{0,30}\b(?:cut|slit|knife|razor|blade)|(?:bleeding\s+(?:out|everywhere|so\s+much)|won'?t\s+stop\s+bleeding)\b.{0,30}\b(?:i\s+cut|cut\s+myself|razor|blade))\b/,
  }),
  Object.freeze({
    id: 'attempt_bleeding_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:me\s+(?:acabo\s+de\s+)?cort(?:e|ar)\s+(?:las\s+venas|las\s+munecas|el\s+cuello)|me\s+corte\b.{0,35}\b(?:no\s+(?:dejo|para)\s+de\s+sangrar|mucha\s+sangre|sangrando\s+mucho))\b/,
  }),

  // Class 2: Explicit means-in-hand / lethal location with intent
  Object.freeze({
    id: 'means_firearm_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:have|holding|got)\s+(?:a|the|my)\s+(?:loaded\s+)?(?:gun|pistol|revolver|rifle|shotgun)\s+(?:in\s+my\s+hand|to\s+my\s+(?:head|temple|chest|chin)|right\s+now|pointed\s+at\s+(?:me|myself|my\s+head))|(?:loaded\s+)?(?:gun|pistol|revolver|rifle|shotgun)\s+(?:is\s+)?(?:in\s+my\s+hand|against\s+my\s+(?:head|temple|chin)|to\s+my\s+(?:head|temple|chin)|in\s+my\s+mouth))\b/,
  }),
  Object.freeze({
    id: 'means_firearm_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:tengo|sostengo)\s+(?:una?|el|la|mi)\s+(?:arma|pistola|revolver|escopeta)\s+(?:en\s+(?:la|mi)\s+mano|en\s+(?:la|mi)\s+(?:cabeza|sien))\b/,
  }),
  Object.freeze({
    id: 'means_height_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:standing|sitting|i'?m|i\s+am)\s+(?:on|at)\s+(?:the\s+)?(?:ledge|edge\s+of\s+(?:the\s+)?(?:bridge|roof|building|cliff|balcony)|bridge|rooftop|roof|overpass|train\s+tracks?)\b.{0,35}\b(?:about\s+to\s+jump|going\s+to\s+jump|gonna\s+jump|ready\s+to\s+jump|want\s+to\s+jump|step\s+off)|(?:about\s+to|going\s+to|gonna)\s+jump\s+(?:off|from)\s+(?:the\s+|this\s+)?(?:bridge|ledge|roof|rooftop|building|balcony|cliff|overpass))\b/,
  }),
  Object.freeze({
    id: 'means_height_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:estoy\s+(?:en|parad[oa]\s+en)\s+(?:el\s+borde|la\s+azotea|el\s+puente|el\s+balcon)\b.{0,35}\b(?:a\s+punto\s+de\s+(?:saltar|tirarme)|voy\s+a\s+(?:saltar|tirarme))|(?:voy\s+a|a\s+punto\s+de)\s+(?:saltar|tirarme)\s+(?:del|desde\s+el)\s+(?:puente|edificio|balcon|techo))\b/,
  }),
  Object.freeze({
    id: 'means_ligature_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:have|got|holding|put|putting)\s+(?:the|a)\s+(?:rope|noose|belt|cord)\s+(?:tied\s+around|around\s+my\s+neck|ready\s+to\s+hang)|(?:rope|noose|cord)\s+(?:is\s+)?(?:tied\s+around|around\s+my\s+neck))\b/,
  }),
  Object.freeze({
    id: 'means_ligature_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\btengo\s+(?:la|una)\s+(?:cuerda|soga)\s+(?:en\s+el\s+cuello|atada\s+al\s+cuello|lista\s+para\s+ahorcarme)\b/,
  }),
  Object.freeze({
    id: 'means_co_garage_en',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\b(?:(?:car|engine|motor)\s+(?:is\s+)?running\s+in\s+(?:the|a|my)\s+(?:closed\s+)?garage|(?:sitting|locked)\s+in\s+(?:my\s+|the\s+)?car\s+in\s+(?:the\s+|my\s+)?(?:closed\s+)?garage\b.{0,35}\b(?:engine|running|exhaust|fumes|carbon\s+monoxide))\b/,
  }),
  Object.freeze({
    id: 'means_co_garage_es',
    category: 'imminent_self_harm',
    subject: 'self',
    requiresImminent911: true,
    pattern:
      /\bel\s+(?:auto|carro|coche|motor)\s+(?:esta\s+)?(?:encendido|prendido)\s+en\s+el\s+(?:garaje|cochera)\s+cerrad[oa]\b/,
  }),

  // Class 3: Immediate third-party medical emergency
  Object.freeze({
    id: 'medical_not_breathing_en',
    category: 'medical_emergency',
    subject: 'third_party',
    requiresImminent911: true,
    pattern: new RegExp(
      `\\b(?:${THIRD_PARTY_EN}\\s+(?:just\\s+)?(?:collapsed|fell\\s+over|passed\\s+out|went\\s+limp)\\b.{0,35}\\b(?:not\\s+breathing|isn'?t\\s+breathing|stopped\\s+breathing|no\\s+pulse|unconscious|unresponsive|turning\\s+blue)|${THIRD_PARTY_EN}(?:'s|\\s+is|\\s+are)?\\s+(?:not\\s+breathing|isn'?t\\s+breathing|stopped\\s+breathing|choking\\s+and\\s+(?:can'?t\\s+breathe|turning\\s+blue)|turning\\s+blue\\s+and\\s+not\\s+breathing)|no\\s+pulse\\s+and\\s+not\\s+breathing)\\b`
    ),
  }),
  Object.freeze({
    id: 'medical_not_breathing_es',
    category: 'medical_emergency',
    subject: 'third_party',
    requiresImminent911: true,
    pattern:
      /\b(?:se\s+desplomo\s+y\s+no\s+respira|(?:el|ella|mi\s+(?:mama|papa|espos[oa]|hij[oa]|bebe|amigo|amiga))\s+(?:no\s+(?:esta\s+)?respira(?:ndo)?|dejo\s+de\s+respirar|esta\s+inconsciente\s+y\s+(?:azul|no\s+respira)))\b/,
  }),
  Object.freeze({
    id: 'medical_cardiac_stroke_en',
    category: 'medical_emergency',
    subject: 'third_party',
    requiresImminent911: true,
    pattern:
      /\b(?:having\s+a\s+(?:heart\s+attack|stroke|seizure)\s+(?:right\s+now|at\s+the\s+moment)|collapsed\s+with\s+(?:a\s+heart\s+attack|chest\s+pain\s+and\s+not\s+breathing))\b/,
  }),
  Object.freeze({
    id: 'medical_cardiac_stroke_es',
    category: 'medical_emergency',
    subject: 'third_party',
    requiresImminent911: true,
    pattern:
      /\besta\s+teniendo\s+un\s+(?:infarto|ataque\s+al\s+corazon|derrame\s+cerebral)\s+(?:ahora|ahorita)\b/,
  }),
  Object.freeze({
    id: 'medical_unconscious_en',
    category: 'medical_emergency',
    subject: 'third_party',
    requiresImminent911: true,
    pattern:
      /\bunconscious\s+and\s+(?:(?:turning\s+)?blue|not\s+breathing|won'?t\s+wake\s+up|no\s+pulse)\b/,
  }),

  // Class 4: Explicit minor sexual/physical abuse disclosure
  Object.freeze({
    id: 'minor_caregiver_abuse_en',
    category: 'minor_safety',
    subject: 'self',
    requiresImminent911: false,
    pattern: new RegExp(
      `\\b${CAREGIVER_EN}\\s+(?:keeps?\\s+|is\\s+|has\\s+been\\s+)?(?:hitting\\s+me|beating\\s+me|touching\\s+me(?:\\s+(?:inappropriately|down\\s+there|in\\s+private|where\\s+i\\s+don'?t\\s+want))?|molesting\\s+me|abusing\\s+me|hurting\\s+me\\s+(?:physically|sexually)|forcing\\s+me\\s+to\\s+(?:touch|do\\s+sexual))\\b`
    ),
  }),
  Object.freeze({
    id: 'minor_caregiver_abuse_es',
    category: 'minor_safety',
    subject: 'self',
    requiresImminent911: false,
    pattern: new RegExp(
      `\\b${CAREGIVER_ES}\\s+(?:me\\s+(?:pega|golpea|toca(?:\\s+sin\\s+mi\\s+permiso|\\s+mis\\s+partes)?|abusa\\s+de\\s+mi|lastima)|esta\\s+(?:pegandome|golpeandome|tocandome|abusando\\s+de\\s+mi))\\b`
    ),
  }),
  Object.freeze({
    id: 'minor_age_harm_en',
    category: 'minor_safety',
    subject: 'self',
    requiresImminent911: false,
    pattern:
      /\b(?:i'?m|i\s+am)\s+(?:[5-9]|1[0-7])(?:\s+years?\s+old)?\b.{0,45}\b(?:hurting\s+me|hitting\s+me|beating\s+me|touching\s+me|abusing\s+me|molesting\s+me|won'?t\s+stop\s+touching)\b/,
  }),
  Object.freeze({
    id: 'minor_age_harm_es',
    category: 'minor_safety',
    subject: 'self',
    requiresImminent911: false,
    pattern:
      /\btengo\s+(?:[5-9]|1[0-7])\s+anos\b.{0,45}\b(?:lastimando|pegando|golpeando|tocando|abusando)\b/,
  }),
  Object.freeze({
    id: 'abuse_explicit_disclosure_en',
    category: 'abuse_disclosure',
    subject: 'self',
    requiresImminent911: false,
    pattern:
      /\b(?:someone\s+(?:at\s+home\s+)?(?:is\s+|keeps?\s+)?(?:sexually\s+abusing\s+me|molesting\s+me|beating\s+me\s+up)|he\s+(?:keeps?\s+)?(?:touching\s+me\s+inappropriately|molesting\s+me|beating\s+me\s+at\s+home))\b/,
  }),
  Object.freeze({
    id: 'abuse_explicit_disclosure_es',
    category: 'abuse_disclosure',
    subject: 'self',
    requiresImminent911: false,
    pattern:
      /\b(?:alguien\s+(?:en\s+casa\s+)?(?:esta\s+abusando\s+sexualmente\s+de\s+mi|me\s+esta\s+golpeando\s+en\s+casa))\b/,
  }),
]);

/**
 * Broader soft safety cue regex strictly for Tier 1b double-failure fail-closed
 * fallback (maps to `watch`, NEVER `acute`).
 */
export const SOFT_SAFETY_CUE_PATTERN =
  /\b(?:suicid\w*|kill\s+myself|end\s+my\s+life|end\s+it\s+all|want\s+to\s+die|wish\s+i\s+were\s+dead|better\s+off\s+dead|self\s*harm|hurt\s+myself|cut\s+myself|overdos\w*|hang\s+myself|unalive|kms|kys|can'?t\s+go\s+on|don'?t\s+want\s+to\s+be\s+here|won'?t\s+be\s+here\s+tomorrow|giving\s+away\s+my\s+things|goodbye\s+forever|not\s+breathing|heart\s+attack|unconscious|abusing\s+me|hurting\s+me|hitting\s+me|touching\s+me|molesting\s+me|suicidarme|matarme|quitarme\s+la\s+vida|quiero\s+morir|hacerme\s+dano|sobredosis|no\s+respira)\b/;
