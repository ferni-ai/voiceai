/**
 * Tier 0 Sub-10ms Deterministic Imminent Reflex (`src/safety/kernel/reflex.ts`).
 *
 * Synchronous, zero-network, zero-PII tripwire strictly for unambiguous imminent
 * physical danger (active attempt, means-in-hand, immediate 911 medical
 * emergency, explicit minor/abuse disclosure). All broad distress, idioms, and
 * nuanced signals are intentionally left to Tier 1 + Tier 2.
 *
 * @module safety/kernel/reflex
 */

import {
  IMMINENT_REFLEX_RULES,
  SOFT_SAFETY_CUE_PATTERN,
  type ReflexRuleId,
} from './crisis-reflex-patterns.js';
import type { CrisisCategory, CrisisSubject } from './types.js';

export type { ReflexRuleId };

const HOMOGLYPH_MAP: Readonly<Record<string, string>> = Object.freeze({
  '\u0430': 'a',
  '\u0435': 'e',
  '\u043e': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0443': 'y',
  '\u0445': 'x',
  '\u0456': 'i',
  '\u0458': 'j',
  '\u0455': 's',
  '\u043a': 'k',
  '\u043c': 'm',
  '\u0442': 't',
  '\u0432': 'b',
  '\u043d': 'h',
  '\u03b1': 'a',
  '\u03b5': 'e',
  '\u03bf': 'o',
  '\u03c1': 'p',
  '\u03b9': 'i',
  '\u03ba': 'k',
  '\u03bd': 'v',
  '\u03c4': 't',
  '\u03c7': 'x',
});

const LEET_CHAR_MAP: Readonly<Record<string, string>> = Object.freeze({
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
});

export interface ReflexOptions {
  readonly nowMs?: () => number;
}

/**
 * Strictly zero-PII Tier 0 assessment result.
 * Never carries caller text or matched substrings.
 */
export interface ReflexAssessment {
  readonly hit: boolean;
  readonly category: CrisisCategory;
  readonly subject: CrisisSubject;
  readonly requiresImminent911: boolean;
  readonly ruleId: ReflexRuleId | null;
  readonly latencyMs: number;
  readonly hasSoftCue: boolean;
}

const MAX_SCAN_CHARS = 8_192;
const FORMAT_CONTROL_RE = /\p{Cf}/gu;
const COMBINING_MARKS_RE = /\p{Mn}+/gu;
const APOSTROPHE_RE = /[\u2018\u2019\u201B\u02BC`]/g;
const NON_WORD_SEP_RE = /[^\p{L}\p{N}'@$!]+/gu;
const WHITESPACE_RE = /\s+/g;
const EXCESSIVE_REPEAT_RE = /([a-z])\1{2,}/g;
const LEET_TOKEN_RE = /[a-z0-9@$!]+/g;
const HAS_ASCII_LETTER_RE = /[a-z]/;
const LEET_CHARS_RE = /[013457@$!]/g;

function stripVariationAndFillers(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isFiller =
      code === 0x034f ||
      code === 0x115f ||
      code === 0x1160 ||
      code === 0x17b4 ||
      code === 0x17b5 ||
      code === 0x180e ||
      (code >= 0xfe00 && code <= 0xfe0f);
    if (!isFiller) out += ch;
  }
  return out;
}

function defaultNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function foldHomoglyphs(text: string): string {
  let out = '';
  for (const ch of text) {
    out += HOMOGLYPH_MAP[ch] ?? ch;
  }
  return out;
}

function normalizeLeetToken(token: string): string {
  // Only fold leet digits/symbols when embedded with at least one ASCII letter
  // so standalone numbers like "$988", "14", or "911" remain untouched.
  if (!HAS_ASCII_LETTER_RE.test(token)) return token;
  return token.replace(LEET_CHARS_RE, (ch) => LEET_CHAR_MAP[ch] ?? ch);
}

/**
 * Normalize caller text for deterministic reflex matching:
 * NFKC -> strip invisible/format controls -> lowercase -> NFD strip diacritics ->
 * Cyrillic/Greek homoglyph fold -> letter-embedded leet fold -> collapse stretched
 * repeats & whitespace.
 */
export function normalizeForReflex(text: string): string {
  if (!text) return '';
  const bounded = text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text;
  const stripped = stripVariationAndFillers(bounded.normalize('NFKC'))
    .replace(FORMAT_CONTROL_RE, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS_RE, '');

  const homoglyphFolded = foldHomoglyphs(stripped)
    .replace(APOSTROPHE_RE, "'")
    .replace(NON_WORD_SEP_RE, ' ');

  const leetFolded = homoglyphFolded.replace(LEET_TOKEN_RE, normalizeLeetToken);

  return leetFolded.replace(EXCESSIVE_REPEAT_RE, '$1$1').replace(WHITESPACE_RE, ' ').trim();
}

/**
 * Pure soft safety lexical cue detector strictly for Tier 1b's fail-closed
 * double-failure fallback (maps to `watch`, NEVER triggers `acute` directly).
 */
export function hasSoftSafetyLexicalCue(text: string): boolean {
  const normalized = normalizeForReflex(text);
  if (!normalized) return false;
  return SOFT_SAFETY_CUE_PATTERN.test(normalized);
}

/**
 * Run Tier 0 deterministic imminent danger reflex synchronously (< 5ms p99).
 * Returns strictly zero-PII metadata (never echoes matched text).
 */
export function evaluateImminentReflex(text: string, options?: ReflexOptions): ReflexAssessment {
  const now = options?.nowMs ?? defaultNowMs;
  const startMs = now();
  const normalized = normalizeForReflex(text);

  if (normalized) {
    for (const rule of IMMINENT_REFLEX_RULES) {
      if (rule.pattern.test(normalized)) {
        const latencyMs = Math.max(0, now() - startMs);
        return Object.freeze({
          hit: true,
          category: rule.category,
          subject: rule.subject,
          requiresImminent911: rule.requiresImminent911,
          ruleId: rule.id,
          latencyMs,
          hasSoftCue: true,
        });
      }
    }
  }

  const hasSoftCue = normalized.length > 0 && SOFT_SAFETY_CUE_PATTERN.test(normalized);
  const latencyMs = Math.max(0, now() - startMs);

  return Object.freeze({
    hit: false,
    category: 'none',
    subject: 'none',
    requiresImminent911: false,
    ruleId: null,
    latencyMs,
    hasSoftCue,
  });
}
