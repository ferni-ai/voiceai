/**
 * MEMORY_VOICE_EDIT: the remembered facts a spoken correction most likely means, when it
 * quotes none exactly (replace-remembered.ts).
 *
 * "That's wrong, my sister's name is Dana" rarely quotes the saved line, and the exact
 * match then changes nothing. These are the facts recall reads now that share a whole
 * word with what was said (the forget matcher's words: folded, stemmed, stopwords out),
 * most shared first, each as the line the recall note shows, which replace-remembered
 * accepts as a quote. Nothing is changed here: the model asks the caller which one they
 * mean and quotes that line back, so a guess never replaces a fact.
 *
 * @module memory/dynamic/near-remembered
 */
import { forgetTokens } from '../domain/forgotten.js';

/** At most this many lines: enough to ask "which one?", few enough to say aloud. */
export const MAX_NEAR = 3;

/** The extractor's and recall's names for the caller themself (session-recall.ts). */
const SELF = /^(?:speaker|user|me)$/i;

const text = (v: unknown): string => String(v ?? '').trim();

/** The fact as the recall note shows it ("Dana: name = Diana"), under the caller's name or "them". */
export function quotableLine(d: Record<string, unknown>, userName?: string): string {
  const entity = text(d.entityName);
  const key = text(d.key).replace(/_/g, ' ');
  const value = text(d.value);
  const subject = SELF.test(entity) ? userName || 'them' : entity;
  return key ? `${subject}: ${key} = ${value}` : value;
}

/** Up to MAX_NEAR of `facts` sharing a whole word with `said`, most shared first. */
export function nearRemembered(
  facts: ReadonlyArray<{ data: Record<string, unknown> }>,
  said: readonly string[],
  userName?: string
): string[] {
  const want = new Set(said.flatMap((s) => forgetTokens(s)));
  if (want.size === 0) return [];
  const scored = facts
    .filter((f) => text(f.data.value) !== '')
    .map((f) => {
      const words = forgetTokens(
        `${text(f.data.entityName)} ${text(f.data.key).replace(/_/g, ' ')} ${text(f.data.value)}`
      );
      return {
        line: quotableLine(f.data, userName),
        shared: words.filter((w) => want.has(w)).length,
      };
    })
    .filter((s) => s.shared > 0)
    .sort((a, b) => b.shared - a.shared);
  return [...new Set(scored.map((s) => s.line))].slice(0, MAX_NEAR);
}
