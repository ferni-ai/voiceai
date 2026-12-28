/**
 * PERSONA_DIRECTOR_VOICE (off by default): how a teammate talks, for a line the director
 * writes in their voice (handoff arrivals and handovers, cue lines; speech/direction).
 *
 * The director used to get one sentence per persona ("An energetic, celebratory planner.
 * Bright and personal."), so the lines it wrote for different teammates came out alike,
 * and the legends had none, so their lines were written as Ferni. Each bundle's
 * identity/character-spark.md already says how that persona lights up, laughs and comforts.
 * The print is three of its paragraphs: their colour, how they laugh, and how they are when
 * someone hurts. Nothing is written twice: change the spark and the print follows.
 *
 * @module personas/voice-print
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createLogger } from '../utils/safe-logger.js';
import { getBundleSearchPaths } from './bundles/loader.js';

const log = createLogger({ module: 'VoicePrint' });

export const SPARK_FILE = join('identity', 'character-spark.md');

/** The director's prompt is small and fast: the print stays under this. */
export const VOICE_PRINT_MAX_CHARS = 900;

/** The spark paragraphs that make the print, in the order it gives them. */
const PARTS: readonly RegExp[] = [
  /^Your colou?r is\b/,
  /^You (?:laugh|chuckle)\b/,
  /^When someone (?:is hurting|is struggling|has slipped)\b/,
];

const paragraphsOf = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p !== '' && !p.startsWith('#'));

/** The sentences of `text` that fit in `max` characters, whole sentences only. */
function clipToSentences(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

/** The print from a spark file's text, or undefined when it has none of the parts. */
export function voicePrintFrom(spark: string): string | undefined {
  const paragraphs = paragraphsOf(spark);
  const picked = PARTS.flatMap((part) => paragraphs.find((p) => part.test(p)) ?? []);
  if (picked.length === 0) return undefined;
  return clipToSentences(picked.join(' '), VOICE_PRINT_MAX_CHARS);
}

const prints = new Map<string, string | null>();

/** The persona's voice print from its bundle's spark, read once; undefined without one. */
export function voicePrint(personaId: string): string | undefined {
  const known = prints.get(personaId);
  if (known !== undefined) return known ?? undefined;
  let print: string | null = null;
  for (const root of getBundleSearchPaths()) {
    const file = join(root, personaId, SPARK_FILE);
    try {
      print = voicePrintFrom(readFileSync(file, 'utf8')) ?? null;
      break;
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      if (!missing) log.warn({ file, error: String(error) }, 'Unreadable character spark');
    }
  }
  prints.set(personaId, print);
  return print ?? undefined;
}

/** For tests: forgets every print read. */
export function resetVoicePrints(): void {
  prints.clear();
}
