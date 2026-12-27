/**
 * Shared Vocabulary Word-Boundary Matching Helper
 *
 * Prevents substring false positives (e.g., "blue" matching "bluegrass" or
 * "low" matching "allow") when scanning utterances against shared vocabularies.
 *
 * @module tools/semantic-router/vocabulary/word-match
 */

function escapeRegexChars(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Check if a term exists as a complete word/phrase in text. */
export function matchesAsWord(term: string, text: string): boolean {
  const pattern = new RegExp(`\\b${escapeRegexChars(term)}\\b`, 'i');
  return pattern.test(text);
}
